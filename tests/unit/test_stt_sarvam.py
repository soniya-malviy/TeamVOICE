"""Sarvam batch STT (meetings), dictation and read-aloud adapters, against a mocked Sarvam API."""

import base64
import json

import httpx
import pytest
import respx
from pydantic import SecretStr

from app.adapters.speech.factory import build_speech
from app.adapters.speech.sarvam import SarvamDictation, SarvamTextToSpeech, split_for_tts
from app.adapters.speech.stub import StubDictation
from app.adapters.stt.factory import build_speech_to_text
from app.adapters.stt.sarvam import JOB_PATH, SARVAM_BASE_URL, SarvamSpeechToText, parse_output, sarvam_language
from app.config import Settings
from app.domain.errors import InvalidInputError, ProviderError
from app.ports.providers import TranscriptionOptions

API = SARVAM_BASE_URL
UPLOAD_URL = "https://blob.test/in/meeting.m4a?sig=1"
OUTPUT_URL = "https://blob.test/out/0.json?sig=2"

OUTPUT = {
    "request_id": "r1",
    "transcript": "Namaste sab. Pricing pe baat karte hain. Sure.",
    "language_code": "hi-IN",
    "diarized_transcript": {
        "entries": [
            {"transcript": "Namaste sab.", "start_time_seconds": 0.0, "end_time_seconds": 1.4, "speaker_id": "0"},
            {"transcript": "Pricing pe baat karte hain.", "start_time_seconds": 1.2, "end_time_seconds": 3.0,
             "speaker_id": "0"},
            {"transcript": "Sure.", "start_time_seconds": 3.1, "end_time_seconds": 3.6, "speaker_id": "SPEAKER_01"},
        ]
    },
}  # fmt: skip


async def _no_sleep(_: float) -> None:
    return None


def _mock_job(states: list[str], *, output: dict | None = None, job_details: list | None = None) -> dict:
    routes = {
        "create": respx.post(f"{API}{JOB_PATH}").mock(
            return_value=httpx.Response(202, json={"job_id": "job_1", "job_state": "Accepted",
                                                   "storage_container_type": "Azure_V1"})
        ),
        "upload_links": respx.post(f"{API}{JOB_PATH}/upload-files").mock(
            return_value=httpx.Response(200, json={"job_id": "job_1",
                                                   "upload_urls": {"meeting.m4a": {"file_url": UPLOAD_URL}},
                                                   "storage_container_type": "Azure_V1"})
        ),
        "put": respx.put(UPLOAD_URL).mock(return_value=httpx.Response(201)),
        "start": respx.post(f"{API}{JOB_PATH}/job_1/start").mock(return_value=httpx.Response(200, json={})),
        "status": respx.get(f"{API}{JOB_PATH}/job_1/status").mock(
            side_effect=[
                httpx.Response(200, json={
                    "job_id": "job_1", "job_state": s, "successful_files_count": int(s == "Completed"),
                    "job_details": job_details if job_details is not None else
                    [{"inputs": [{"file_name": "meeting.m4a", "file_id": "i"}],
                      "outputs": [{"file_name": "0.json", "file_id": "o"}], "state": "Success"}],
                })
                for s in states
            ]
        ),
        "download_links": respx.post(f"{API}{JOB_PATH}/download-files").mock(
            return_value=httpx.Response(200, json={"download_urls": {"0.json": {"file_url": OUTPUT_URL}}})
        ),
        "output": respx.get(OUTPUT_URL).mock(return_value=httpx.Response(200, json=output or OUTPUT)),
    }  # fmt: skip
    return routes


@respx.mock
async def test_batch_job_flow_returns_diarized_transcript() -> None:
    routes = _mock_job(["Running", "Running", "Completed"])
    stt = SarvamSpeechToText("sk", client=httpx.AsyncClient(), sleep=_no_sleep)
    t = await stt.transcribe(b"audio", "audio/mp4", TranscriptionOptions(keyterms=["Pricing", " pricing ", "x" * 65]))

    assert [(s.speaker, s.start_ms, s.end_ms, s.text) for s in t.segments] == [
        (0, 0, 1400, "Namaste sab."),
        (0, 1400, 3000, "Pricing pe baat karte hain."),  # same-speaker overlap trimmed
        (1, 3100, 3600, "Sure."),
    ]
    assert t.provider == "sarvam" and t.language == "hi-IN" and t.languages == ["hi-IN"] and t.duration_ms == 3600

    params = json.loads(routes["create"].calls.last.request.content)["job_parameters"]
    assert params == {
        "model": "saaras:v4",
        "mode": "transcribe",
        "language_code": "unknown",
        "with_diarization": True,
        "keyterms": ["Pricing"],
    }
    assert routes["create"].calls.last.request.headers["api-subscription-key"] == "sk"
    put = routes["put"].calls.last.request
    assert put.headers["x-ms-blob-type"] == "BlockBlob" and put.headers["content-type"] == "audio/mp4"
    assert "api-subscription-key" not in put.headers  # the presigned URL is the credential
    assert routes["status"].call_count == 3
    assert json.loads(routes["download_links"].calls.last.request.content) == {"job_id": "job_1", "files": ["0.json"]}


@respx.mock
async def test_failed_job_with_bad_input_is_not_retryable() -> None:
    _mock_job(["Failed"], job_details=[{"state": "API Error", "error_message": "Unsupported audio"}])
    stt = SarvamSpeechToText("sk", client=httpx.AsyncClient(), sleep=_no_sleep)
    with pytest.raises(ProviderError) as exc:
        await stt.transcribe(b"audio", "audio/mp4", TranscriptionOptions())
    assert not exc.value.retryable and "Unsupported audio" in str(exc.value)


@respx.mock
async def test_job_that_never_finishes_times_out_retryably() -> None:
    _mock_job(["Running"] * 5)
    stt = SarvamSpeechToText("sk", client=httpx.AsyncClient(), sleep=_no_sleep, max_wait_s=0)
    with pytest.raises(ProviderError) as exc:
        await stt.transcribe(b"audio", "audio/mp4", TranscriptionOptions())
    assert exc.value.retryable


@respx.mock
async def test_rate_limited_create_is_retryable() -> None:
    respx.post(f"{API}{JOB_PATH}").mock(return_value=httpx.Response(429, json={"error": {"message": "slow down"}}))
    with pytest.raises(ProviderError) as exc:
        await SarvamSpeechToText("sk", client=httpx.AsyncClient()).transcribe(b"a", "audio/wav", TranscriptionOptions())
    assert exc.value.retryable


def test_parse_output_without_diarization_uses_timestamps() -> None:
    body = {
        "transcript": "hello world",
        "language_code": "en-IN",
        "timestamps": {"words": ["hello", "world"], "start_time_seconds": [0, 1.0], "end_time_seconds": [0.9, 2.0]},
    }
    t = parse_output(body, "sarvam")
    assert [(s.speaker, s.start_ms, s.text) for s in t.segments] == [(0, 0, "hello"), (0, 1000, "world")]


def test_language_mapping() -> None:
    assert sarvam_language("multi") == "unknown" and sarvam_language(None) == "unknown"
    assert sarvam_language("hi") == "hi-IN" and sarvam_language("ta-IN") == "ta-IN"


def test_split_for_tts_keeps_pieces_under_the_limit() -> None:
    text = "Short one. " + "word " * 100 + "। Done!"
    pieces = split_for_tts(text, limit=120)
    assert all(len(p) <= 120 for p in pieces) and len(pieces) > 1
    assert " ".join(pieces).split() == " ".join(text.split()).split()


@respx.mock
async def test_dictation_posts_clip_and_reads_transcript() -> None:
    route = respx.post(f"{API}/speech-to-text").mock(
        return_value=httpx.Response(200, json={"transcript": " Kal launch hai? ", "language_code": "hi-IN"})
    )
    clip = await SarvamDictation("sk", client=httpx.AsyncClient()).transcribe_clip(b"webm", "audio/webm;codecs=opus")
    assert clip.text == "Kal launch hai?" and clip.language == "hi-IN"
    sent = route.calls.last.request.content
    assert b'filename="clip.webm"' in sent and b"saaras:v4" in sent and b"unknown" in sent


@respx.mock
async def test_tts_joins_pieces_and_validates_voice() -> None:
    route = respx.post(f"{API}/text-to-speech").mock(
        return_value=httpx.Response(200, json={"request_id": "r", "audios": [base64.b64encode(b"MP3").decode()]})
    )
    tts = SarvamTextToSpeech("sk", client=httpx.AsyncClient())
    speech = await tts.synthesize("Hello there. " * 400, speaker="priya", pace=1.2)
    assert speech.mime_type == "audio/mpeg" and speech.audio == b"MP3" * route.call_count and route.call_count >= 2
    body = json.loads(route.calls.last.request.content)
    assert body["speaker"] == "priya" and body["language_code"] == "en-IN" and body["model"] == "bulbul:v3"
    assert body["output_audio_codec"] == "mp3" and len(body["text"]) <= 2400
    with pytest.raises(InvalidInputError):
        await tts.synthesize("hi", speaker="nobody")
    with pytest.raises(InvalidInputError):
        await tts.synthesize("hi", language="fr-FR")


def test_factories() -> None:
    key = SecretStr("k")
    assert build_speech_to_text(Settings(stt_provider="sarvam", sarvam_api_key=key)).name == "sarvam"
    with pytest.raises(ValueError):
        build_speech_to_text(Settings(stt_provider="sarvam"))
    assert build_speech(Settings()) == (None, None)  # no key: voice features off
    dictation, tts = build_speech(Settings(sarvam_api_key=key))
    assert isinstance(dictation, SarvamDictation) and isinstance(tts, SarvamTextToSpeech)
    assert isinstance(build_speech(Settings(speech_provider="fake"))[0], StubDictation)
    assert build_speech(Settings(sarvam_api_key=key, speech_provider="off")) == (None, None)
