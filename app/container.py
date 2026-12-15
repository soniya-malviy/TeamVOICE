"""Composition root: the only module that knows which concrete adapter implements each port.

Factories pick an adapter from Settings (Factory + Strategy). Tests build a Container with fakes instead.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.config import Settings
from app.ports.providers import (
    AudioAssembler,
    AuthHandoffs,
    AuthVerifier,
    Dictation,
    LanguageModel,
    ObjectStorage,
    RateLimiter,
    SpeechToText,
    TextToSpeech,
)
from app.ports.repositories import UnitOfWorkFactory


@dataclass(frozen=True)
class Container:
    settings: Settings
    uow: UnitOfWorkFactory
    auth: AuthVerifier
    storage: ObjectStorage
    stt: SpeechToText
    llm: LanguageModel
    audio: AudioAssembler
    rate_limiter: RateLimiter
    handoffs: AuthHandoffs
    # Voice features (quick dictation, read-aloud). None when switched off; the /speech routes then answer 503.
    dictation: Dictation | None = None
    tts: TextToSpeech | None = None


def _auth(settings: Settings, verifier: AuthVerifier) -> AuthVerifier:
    if not settings.dev_auth:
        return verifier
    from app.adapters.auth.dev import DevAuthVerifier

    return DevAuthVerifier(verifier, settings.dev_user_id)


def build_container(settings: Settings) -> Container:
    # Imports are local so a missing optional vendor never breaks importing the app.
    from app.adapters.audio.ffmpeg import FfmpegAudioAssembler
    from app.adapters.auth.supabase import SupabaseJwtVerifier
    from app.adapters.db.uow import SqlAlchemyUnitOfWorkFactory
    from app.adapters.handoff.memory import InMemoryAuthHandoffs
    from app.adapters.llm.factory import build_language_model
    from app.adapters.ratelimit.memory import InMemoryRateLimiter
    from app.adapters.speech.factory import build_speech
    from app.adapters.storage.supabase import SupabaseStorage
    from app.adapters.stt.factory import build_speech_to_text

    dictation, tts = build_speech(settings)
    return Container(
        settings=settings,
        uow=SqlAlchemyUnitOfWorkFactory.from_url(settings.database_url),
        auth=_auth(settings, SupabaseJwtVerifier.from_settings(settings)),
        storage=SupabaseStorage.from_settings(settings),
        stt=build_speech_to_text(settings),
        llm=build_language_model(settings),
        audio=FfmpegAudioAssembler(),
        rate_limiter=InMemoryRateLimiter(),
        handoffs=InMemoryAuthHandoffs(),
        dictation=dictation,
        tts=tts,
    )
