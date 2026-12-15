"""Deterministic dictation and read-aloud for local development without vendor keys (SPEECH_PROVIDER=fake)."""

import io
import wave

from app.domain.errors import InvalidInputError, ProviderError
from app.ports.providers import ClipTranscript, SynthesizedSpeech


class StubDictation:
    name = "stub-speech"

    async def transcribe_clip(self, audio: bytes, mime_type: str, *, language: str | None = None) -> ClipTranscript:
        if not audio:
            raise ProviderError(self.name, "empty audio", retryable=False)
        return ClipTranscript(text="What did we decide about the launch date?", language=language or "en-IN")


class StubTextToSpeech:
    name = "stub-speech"

    def __init__(self) -> None:
        self.voices = ["stub"]
        self.languages = ["en-IN", "hi-IN"]

    async def synthesize(
        self, text: str, *, language: str | None = None, speaker: str | None = None, pace: float = 1.0
    ) -> SynthesizedSpeech:
        if not text.strip():
            raise InvalidInputError("Nothing to read aloud")
        buf = io.BytesIO()
        with wave.open(buf, "wb") as w:  # half a second of silence: a real, playable file
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(8000)
            w.writeframes(b"\x00\x00" * 4000)
        return SynthesizedSpeech(audio=buf.getvalue(), mime_type="audio/wav")
