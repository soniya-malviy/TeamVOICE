"""Voice features: speak instead of type (dictation) and listen instead of read (read-aloud).

Both are request/response calls for short audio, separate from the meeting pipeline, which transcribes whole
recordings in the job worker. Audio is posted as the raw request body with its Content-Type (what MediaRecorder
produces), so no multipart parser is needed.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import ContainerDep, CurrentUser, rate_limit
from app.domain.errors import InvalidInputError, UnavailableError
from app.ports.providers import Dictation, TextToSpeech

router = APIRouter(prefix="/speech", tags=["speech"])

MAX_CLIP_BYTES = 8 * 1024 * 1024  # ~30 s of speech in any browser codec fits comfortably
MAX_TTS_CHARS = 7500  # about three provider requests; enough for a summary or an answer


class SpeechConfigOut(BaseModel):
    dictation: bool
    read_aloud: bool
    provider: str | None
    voices: list[str]
    languages: list[str]


class ClipTranscriptOut(BaseModel):
    text: str
    language: str | None


class SynthesizeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    language: str | None = Field(default=None, max_length=10)  # e.g. "hi-IN"; server default when omitted
    speaker: str | None = Field(default=None, max_length=60)
    pace: float = Field(default=1.0, ge=0.5, le=2.0)


def _dictation(container: ContainerDep) -> Dictation:
    if container.dictation is None:
        raise UnavailableError("Dictation is not configured on this server (set SARVAM_API_KEY)")
    return container.dictation


def _tts(container: ContainerDep) -> TextToSpeech:
    if container.tts is None:
        raise UnavailableError("Read-aloud is not configured on this server (set SARVAM_API_KEY)")
    return container.tts


@router.get("/config")
async def speech_config(container: ContainerDep, _user: CurrentUser) -> SpeechConfigOut:
    """What the client may offer: lets the app hide the mic and speaker buttons when the server has no provider."""
    tts = container.tts
    source: Dictation | TextToSpeech | None = container.dictation or tts
    provider = source.name if source else None
    return SpeechConfigOut(
        dictation=container.dictation is not None,
        read_aloud=tts is not None,
        provider=provider,
        voices=list(tts.voices) if tts else [],
        languages=list(tts.languages) if tts else [],
    )


@router.post("/transcribe", dependencies=[Depends(rate_limit("speech"))])
async def transcribe_clip(
    request: Request,
    _user: CurrentUser,
    dictation: Annotated[Dictation, Depends(_dictation)],
    language: Annotated[str | None, Query(max_length=10)] = None,
) -> ClipTranscriptOut:
    """Transcribes one short clip (send the audio bytes as the body, e.g. Content-Type: audio/webm)."""
    mime_type = request.headers.get("content-type", "")
    if not mime_type.startswith(("audio/", "video/webm", "application/octet-stream")):
        raise InvalidInputError("Send the audio as the request body with an audio/* Content-Type")
    audio = bytearray()
    async for part in request.stream():
        audio.extend(part)
        if len(audio) > MAX_CLIP_BYTES:
            raise InvalidInputError("Clip is too long; keep dictation under about 30 seconds")
    if not audio:
        raise InvalidInputError("Empty audio")
    clip = await dictation.transcribe_clip(bytes(audio), mime_type, language=language)
    return ClipTranscriptOut(text=clip.text, language=clip.language)


@router.post(
    "/synthesize",
    dependencies=[Depends(rate_limit("speech"))],
    response_class=Response,
    responses={200: {"content": {"audio/mpeg": {}, "audio/wav": {}}}},
)
async def synthesize(body: SynthesizeIn, _user: CurrentUser, tts: Annotated[TextToSpeech, Depends(_tts)]) -> Response:
    """Reads text aloud; returns the audio file itself."""
    speech = await tts.synthesize(body.text, language=body.language, speaker=body.speaker, pace=body.pace)
    return Response(content=speech.audio, media_type=speech.mime_type, headers={"Cache-Control": "no-store"})
