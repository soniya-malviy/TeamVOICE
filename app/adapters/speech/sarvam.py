"""Sarvam AI for the interactive voice features: quick dictation (Saaras REST) and read-aloud (Bulbul TTS).

Meeting recordings go through the diarizing Batch API in app/adapters/stt/sarvam.py; these two are request/response
calls made while the user waits, so they stay small: a clip of up to ~30 s in, or a few thousand characters out.

Docs: https://docs.sarvam.ai/api-reference/speech-to-text/transcribe
      https://docs.sarvam.ai/api-reference/text-to-speech/convert
"""

from __future__ import annotations

import base64
import re
from typing import Any

import httpx

from app.adapters.http_errors import raise_for_status, transport_error
from app.adapters.stt.sarvam import SARVAM_BASE_URL, audio_filename, sarvam_language
from app.domain.errors import InvalidInputError, ProviderError
from app.ports.providers import ClipTranscript, SynthesizedSpeech

# Bulbul v3 voices (default first). bulbul:v4-flash uses "<name>_<lang>_<style>" personas instead; set
# SARVAM_TTS_VOICES to override this list when you switch models.
BULBUL_V3_VOICES = [
    "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan", "simran", "kavya", "amit", "dev",
    "ishita", "shreya", "ratan", "varun", "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait",
    "anand", "tanya", "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani", "mohit", "kavitha",
    "rehan", "soham", "rupali",
]  # fmt: skip
TTS_LANGUAGES = ["en-IN", "hi-IN", "bn-IN", "gu-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"]
MAX_TTS_REQUEST_CHARS = 2400  # Sarvam's REST limit is 2,500 characters per request; leave headroom
_SENTENCE_END = re.compile(r"(?<=[.!?।॥])\s+")


def split_for_tts(text: str, limit: int = MAX_TTS_REQUEST_CHARS) -> list[str]:
    """Splits text into pieces of at most `limit` characters, preferring sentence and then word boundaries."""
    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE_END.split(" ".join(text.split())):
        while len(sentence) > limit:  # one enormous sentence: cut at the last space before the limit
            cut = sentence.rfind(" ", 0, limit)
            cut = cut if cut > 0 else limit
            head, sentence = sentence[:cut], sentence[cut:].lstrip()
            if current:
                pieces.append(current)
                current = ""
            pieces.append(head)
        if not current:
            current = sentence
        elif len(current) + 1 + len(sentence) <= limit:
            current = f"{current} {sentence}"
        else:
            pieces.append(current)
            current = sentence
    if current:
        pieces.append(current)
    return [p for p in pieces if p.strip()]


class _SarvamClient:
    name = "sarvam"

    def __init__(self, api_key: str, *, base_url: str, client: httpx.AsyncClient | None, timeout_s: float) -> None:
        if not api_key:
            raise ValueError("SARVAM_API_KEY is required for Sarvam speech features")
        self._api_key = api_key
        self._base = base_url.rstrip("/")
        self._client = client or httpx.AsyncClient(timeout=httpx.Timeout(timeout_s, connect=10.0))

    async def _post(self, path: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = await self._client.post(
                f"{self._base}{path}", headers={"api-subscription-key": self._api_key}, **kwargs
            )
        except httpx.HTTPError as e:
            raise transport_error(self.name, e) from e
        raise_for_status(self.name, response)
        try:
            body = response.json()
        except ValueError as e:
            raise ProviderError(self.name, f"{path}: response was not JSON", retryable=True) from e
        if not isinstance(body, dict):
            raise ProviderError(self.name, f"{path}: unexpected response", retryable=False)
        return body


class SarvamDictation(_SarvamClient):
    """Implements Dictation with Sarvam's synchronous speech-to-text endpoint (clips under ~30 s)."""

    def __init__(
        self,
        api_key: str,
        *,
        model: str = "saaras:v4",
        language: str | None = "unknown",
        mode: str = "transcribe",
        base_url: str = SARVAM_BASE_URL,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(api_key, base_url=base_url, client=client, timeout_s=60.0)
        self._model = model
        self._language = language
        self._mode = mode

    async def transcribe_clip(self, audio: bytes, mime_type: str, *, language: str | None = None) -> ClipTranscript:
        if not audio:
            raise ProviderError(self.name, "empty audio", retryable=False)
        mime = mime_type.split(";")[0].strip() or "application/octet-stream"
        data = {
            "model": self._model,
            "mode": self._mode,
            "language_code": sarvam_language(language or self._language),
        }
        body = await self._post(
            "/speech-to-text", data=data, files={"file": (audio_filename(mime, "clip"), audio, mime)}
        )
        detected = body.get("language_code")
        return ClipTranscript(
            text=str(body.get("transcript") or "").strip(),
            language=detected if detected and detected != "unknown" else None,
        )


class SarvamTextToSpeech(_SarvamClient):
    """Implements TextToSpeech with Sarvam Bulbul. Long text is split and the MP3 pieces are joined back to back."""

    def __init__(
        self,
        api_key: str,
        *,
        model: str = "bulbul:v3",
        default_speaker: str = "shubh",
        default_language: str = "en-IN",
        voices: list[str] | None = None,
        sample_rate: int = 24000,
        base_url: str = SARVAM_BASE_URL,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        super().__init__(api_key, base_url=base_url, client=client, timeout_s=60.0)
        self._model = model
        self._default_language = default_language
        listed = voices or (BULBUL_V3_VOICES if model.startswith("bulbul:v3") else [default_speaker])
        self.voices = [default_speaker, *[v for v in listed if v != default_speaker]]
        self.languages = TTS_LANGUAGES
        self._sample_rate = sample_rate

    async def synthesize(
        self, text: str, *, language: str | None = None, speaker: str | None = None, pace: float = 1.0
    ) -> SynthesizedSpeech:
        pieces = split_for_tts(text)
        if not pieces:
            raise InvalidInputError("Nothing to read aloud")
        lang = language or self._default_language
        if lang not in self.languages:
            raise InvalidInputError(f"Unsupported read-aloud language: {lang}")
        voice = speaker or self.voices[0]
        if voice not in self.voices:
            raise InvalidInputError(f"Unknown voice: {voice}")
        audio = bytearray()
        for piece in pieces:
            body = await self._post(
                "/text-to-speech",
                json={
                    "text": piece,
                    "language_code": lang,
                    "model": self._model,
                    "speaker": voice,
                    "pace": min(max(pace, 0.5), 2.0),
                    "speech_sample_rate": self._sample_rate,
                    "output_audio_codec": "mp3",  # MP3 frames concatenate cleanly, unlike WAV headers
                },
            )
            try:
                for chunk in body["audios"]:
                    audio.extend(base64.b64decode(chunk))
            except (KeyError, TypeError, ValueError) as e:
                raise ProviderError(self.name, f"unexpected TTS response: {e}", retryable=False) from e
        return SynthesizedSpeech(audio=bytes(audio), mime_type="audio/mpeg")
