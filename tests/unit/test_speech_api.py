import uuid

from app.adapters.speech.stub import StubDictation, StubTextToSpeech
from tests.fakes import fake_container
from tests.unit.api_helpers import auth, client

USER = uuid.uuid4()


def _voice_container():
    return fake_container(dictation=StubDictation(), tts=StubTextToSpeech())


def test_config_reports_what_is_available() -> None:
    with client() as (c, _):
        off = c.get("/speech/config", headers=auth(USER)).json()
        assert off == {"dictation": False, "read_aloud": False, "provider": None, "voices": [], "languages": []}
    with client(_voice_container()) as (c, _):
        on = c.get("/speech/config", headers=auth(USER)).json()
        assert on["dictation"] and on["read_aloud"] and on["voices"] == ["stub"]


def test_transcribe_clip_from_raw_body() -> None:
    with client(_voice_container()) as (c, _):
        r = c.post(
            "/speech/transcribe?language=en-IN",
            content=b"webm-bytes",
            headers={**auth(USER), "Content-Type": "audio/webm;codecs=opus"},
        )
        assert r.status_code == 200, r.text
        assert r.json() == {"text": "What did we decide about the launch date?", "language": "en-IN"}


def test_transcribe_rejects_non_audio_and_empty() -> None:
    with client(_voice_container()) as (c, _):
        assert c.post("/speech/transcribe", json={"a": 1}, headers=auth(USER)).status_code == 422
        empty = c.post("/speech/transcribe", content=b"", headers={**auth(USER), "Content-Type": "audio/webm"})
        assert empty.status_code == 422


def test_synthesize_returns_audio() -> None:
    with client(_voice_container()) as (c, _):
        r = c.post("/speech/synthesize", json={"text": "Here is your summary."}, headers=auth(USER))
        assert r.status_code == 200 and r.headers["content-type"] == "audio/wav" and r.content[:4] == b"RIFF"
        assert c.post("/speech/synthesize", json={"text": ""}, headers=auth(USER)).status_code == 422
        assert c.post("/speech/synthesize", json={"text": "x", "pace": 3}, headers=auth(USER)).status_code == 422


def test_unconfigured_server_answers_503() -> None:
    with client() as (c, _):
        r = c.post("/speech/synthesize", json={"text": "hi"}, headers=auth(USER))
        assert r.status_code == 503 and r.json()["error"]["type"] == "UnavailableError"


def test_speech_requires_auth() -> None:
    with client(_voice_container()) as (c, _):
        assert c.post("/speech/synthesize", json={"text": "hi"}).status_code == 401
