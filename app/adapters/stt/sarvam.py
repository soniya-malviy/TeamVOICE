"""Sarvam AI speech-to-text (Saaras) for whole meetings, through the Batch API.

Sarvam's synchronous REST endpoint only takes ~30 s of audio and cannot diarize, so a recorded meeting goes through
the batch job flow instead:

    create job -> get a presigned upload URL -> PUT the audio -> start -> poll status -> fetch the output JSON

The output carries `diarized_transcript.entries` (speaker, start, end, text) when diarization is on. Saaras handles
the 22 scheduled Indian languages plus English, including Hinglish-style code-mixing, and auto-detects the language
when `language_code` is "unknown".

Docs: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/batch-api
"""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.adapters.http_errors import raise_for_status, transport_error
from app.adapters.stt.deepgram import monotonic
from app.domain.errors import ProviderError
from app.domain.models import Transcript, TranscriptSegment
from app.ports.providers import TranscriptionOptions

SARVAM_BASE_URL = "https://api.sarvam.ai"
JOB_PATH = "/speech-to-text/job/v1"
# Sarvam limits keyterms to 50 entries of at most 64 characters each, and only saaras:v4 accepts them.
MAX_KEYTERMS = 50
MAX_KEYTERM_CHARS = 64
# "multi" is Deepgram's auto-detect spelling; Sarvam's is "unknown". Either means "detect it".
AUTO_LANGUAGES = frozenset({"", "multi", "auto", "unknown"})

_EXTENSIONS = {
    "audio/mp4": "m4a",
    "audio/m4a": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/mpeg": "mp3",
    "audio/mp3": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/wave": "wav",
    "audio/webm": "webm",
    "video/webm": "webm",
    "audio/ogg": "ogg",
    "audio/opus": "opus",
    "audio/flac": "flac",
    "audio/amr": "amr",
}

Sleep = Callable[[float], Awaitable[None]]


def sarvam_language(code: str | None) -> str:
    """Maps our language setting to Sarvam's: auto-detect is "unknown"; bare "hi" becomes "hi-IN"."""
    value = (code or "").strip()
    if value.lower() in AUTO_LANGUAGES:
        return "unknown"
    return value if "-" in value else f"{value.lower()}-IN"


def audio_filename(mime_type: str, stem: str = "meeting") -> str:
    return f"{stem}.{_EXTENSIONS.get(mime_type.split(';')[0].strip().lower(), 'm4a')}"


def normalize_keyterms(terms: list[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for raw in terms:
        term = " ".join(raw.split())
        key = term.casefold()
        if not term or len(term) > MAX_KEYTERM_CHARS or key in seen:
            continue
        seen.add(key)
        out.append(term)
        if len(out) == MAX_KEYTERMS:
            break
    return out


def _speaker(raw: Any) -> int:
    """Sarvam labels speakers "0", "1" or "SPEAKER_00"; we store small integers."""
    if isinstance(raw, int):
        return raw
    match = re.search(r"\d+", str(raw or ""))
    return int(match.group()) if match else 0


def _ms(seconds: Any) -> int:
    return round(float(seconds) * 1000)


def parse_output(body: dict[str, Any], provider: str) -> Transcript:
    """Builds a Transcript from one batch output file (or a REST response, which has the same fields)."""
    segments: list[TranscriptSegment] = []
    entries = (body.get("diarized_transcript") or {}).get("entries") or []
    for e in entries:
        text = (e.get("transcript") or "").strip()
        if text:
            segments.append(
                TranscriptSegment(
                    speaker=_speaker(e.get("speaker_id")),
                    start_ms=_ms(e.get("start_time_seconds") or 0),
                    end_ms=_ms(e.get("end_time_seconds") or 0),
                    text=text,
                )
            )
    if not segments:
        # Segment granularity: [{text, start, end}]
        for s in body.get("segments") or []:
            if text := (s.get("text") or "").strip():
                segments.append(TranscriptSegment(speaker=0, start_ms=_ms(s["start"]), end_ms=_ms(s["end"]), text=text))
    if not segments:
        # Older parallel-list timestamps: {words: [...], start_time_seconds: [...], end_time_seconds: [...]}
        ts = body.get("timestamps") or {}
        for text, start, end in zip(
            ts.get("words") or [], ts.get("start_time_seconds") or [], ts.get("end_time_seconds") or [], strict=False
        ):
            if text := (text or "").strip():
                segments.append(TranscriptSegment(speaker=0, start_ms=_ms(start), end_ms=_ms(end), text=text))
    if not segments and (text := (body.get("transcript") or "").strip()):
        segments.append(TranscriptSegment(speaker=0, start_ms=0, end_ms=0, text=text))

    language = body.get("language_code")
    languages = [language] if language and language != "unknown" else []
    end = max((s.end_ms for s in segments), default=0)
    return Transcript(
        segments=monotonic(segments),
        language=languages[0] if languages else None,
        languages=languages,
        duration_ms=end or None,
        provider=provider,
    )


class SarvamSpeechToText:
    """Implements SpeechToText with Sarvam's diarizing Batch API."""

    name = "sarvam"

    def __init__(
        self,
        api_key: str,
        *,
        model: str = "saaras:v4",
        language: str | None = "unknown",
        mode: str = "transcribe",
        base_url: str = SARVAM_BASE_URL,
        poll_interval_s: float = 3.0,
        max_wait_s: float = 1800.0,
        client: httpx.AsyncClient | None = None,
        sleep: Sleep = asyncio.sleep,
    ) -> None:
        if not api_key:
            raise ValueError("SARVAM_API_KEY is required for the sarvam STT provider")
        self._api_key = api_key
        self._model = model
        self._language = language
        self._mode = mode
        self._base = base_url.rstrip("/")
        self._poll_interval_s = poll_interval_s
        self._max_wait_s = max_wait_s
        # Uploads of an hour of audio and the output download can take a while; polling calls are quick.
        self._client = client or httpx.AsyncClient(timeout=httpx.Timeout(300.0, connect=10.0))
        self._sleep = sleep

    # --- SpeechToText ---------------------------------------------------------------------------------------

    async def transcribe(self, audio: bytes, mime_type: str, options: TranscriptionOptions) -> Transcript:
        if not audio:
            raise ProviderError(self.name, "empty audio", retryable=False)
        job = await self._api("POST", JOB_PATH, json={"job_parameters": self._job_parameters(options)})
        job_id = job.get("job_id")
        if not isinstance(job_id, str):
            raise ProviderError(self.name, "job creation returned no job_id", retryable=True)

        filename = audio_filename(mime_type)
        upload = await self._api("POST", f"{JOB_PATH}/upload-files", json={"job_id": job_id, "files": [filename]})
        upload_url = ((upload.get("upload_urls") or {}).get(filename) or {}).get("file_url")
        if not isinstance(upload_url, str):
            raise ProviderError(self.name, "no upload URL for the audio file", retryable=True)
        container = str(upload.get("storage_container_type") or job.get("storage_container_type") or "Azure")
        await self._put_audio(upload_url, audio, mime_type, container)

        await self._api("POST", f"{JOB_PATH}/{job_id}/start")
        status = await self._wait(job_id)

        outputs = [
            o["file_name"]
            for detail in status.get("job_details") or []
            for o in detail.get("outputs") or []
            if o.get("file_name")
        ]
        if not outputs:
            raise ProviderError(self.name, f"job {job_id} completed without output files", retryable=False)
        links = await self._api("POST", f"{JOB_PATH}/download-files", json={"job_id": job_id, "files": outputs[:1]})
        url = ((links.get("download_urls") or {}).get(outputs[0]) or {}).get("file_url")
        if not isinstance(url, str):
            raise ProviderError(self.name, "no download URL for the transcript", retryable=True)
        try:
            response = await self._client.get(url)
        except httpx.HTTPError as e:
            raise transport_error(self.name, e) from e
        raise_for_status(self.name, response)
        try:
            return parse_output(response.json(), self.name)
        except (ValueError, KeyError, TypeError) as e:
            raise ProviderError(self.name, f"unexpected output shape: {e}", retryable=False) from e

    # --- internals ------------------------------------------------------------------------------------------

    def _job_parameters(self, options: TranscriptionOptions) -> dict[str, Any]:
        params: dict[str, Any] = {
            "model": self._model,
            "mode": self._mode,
            "language_code": sarvam_language(options.language or self._language),
            "with_diarization": options.diarize,
        }
        if not options.diarize:
            params["timestamp_granularity"] = "segment"
        if self._model.startswith("saaras:v4") and (terms := normalize_keyterms(options.keyterms)):
            params["keyterms"] = terms
        return params

    async def _wait(self, job_id: str) -> dict[str, Any]:
        deadline = time.monotonic() + self._max_wait_s
        while True:
            status = await self._api("GET", f"{JOB_PATH}/{job_id}/status")
            state = status.get("job_state")
            if state == "Completed":
                if status.get("failed_files_count") and not status.get("successful_files_count"):
                    raise ProviderError(self.name, _job_error(status), retryable=_retryable(status))
                return status
            if state == "Failed":
                raise ProviderError(self.name, _job_error(status), retryable=_retryable(status))
            if time.monotonic() >= deadline:
                message = f"job {job_id} still {state} after {self._max_wait_s:.0f}s"
                raise ProviderError(self.name, message, retryable=True)
            await self._sleep(self._poll_interval_s)

    async def _put_audio(self, url: str, audio: bytes, mime_type: str, container: str) -> None:
        headers = {"Content-Type": mime_type.split(";")[0].strip() or "application/octet-stream"}
        if container.lower().startswith("azure"):
            headers["x-ms-blob-type"] = "BlockBlob"  # Azure Blob rejects a PUT without it
        try:
            response = await self._client.put(url, content=audio, headers=headers)
        except httpx.HTTPError as e:
            raise transport_error(self.name, e) from e
        raise_for_status(self.name, response)

    async def _api(self, method: str, path: str, *, json: dict[str, Any] | None = None) -> dict[str, Any]:
        try:
            response = await self._client.request(
                method, f"{self._base}{path}", json=json, headers={"api-subscription-key": self._api_key}
            )
        except httpx.HTTPError as e:
            raise transport_error(self.name, e) from e
        raise_for_status(self.name, response)
        try:
            body = response.json() if response.content else {}
        except ValueError as e:
            raise ProviderError(self.name, f"{path}: response was not JSON", retryable=True) from e
        return body if isinstance(body, dict) else {}


def _job_error(status: dict[str, Any]) -> str:
    details = [d.get("error_message") for d in status.get("job_details") or [] if d.get("error_message")]
    message = status.get("error_message") or (details[0] if details else "") or "unknown error"
    return f"job {status.get('job_id')} failed: {str(message)[:300]}"


def _retryable(status: dict[str, Any]) -> bool:
    """A rejected input ("API Error") will fail again; Sarvam-side failures are worth another attempt."""
    return not any(d.get("state") == "API Error" for d in status.get("job_details") or [])
