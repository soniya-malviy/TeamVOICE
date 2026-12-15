from app.config import Settings
from app.ports.providers import Dictation, TextToSpeech


def build_speech(settings: Settings) -> tuple[Dictation | None, TextToSpeech | None]:
    """Dictation and read-aloud, or (None, None) when the voice features are off."""
    match settings.resolved_speech_provider:
        case "sarvam":
            from app.adapters.speech.sarvam import SarvamDictation, SarvamTextToSpeech

            key = settings.sarvam_api_key.get_secret_value()
            voices = [v.strip() for v in settings.sarvam_tts_voices.split(",") if v.strip()] or None
            return (
                SarvamDictation(key, model=settings.sarvam_stt_model, language=settings.sarvam_stt_language),
                SarvamTextToSpeech(
                    key,
                    model=settings.sarvam_tts_model,
                    default_speaker=settings.sarvam_tts_speaker,
                    default_language=settings.sarvam_tts_language,
                    voices=voices,
                ),
            )
        case "fake":
            from app.adapters.speech.stub import StubDictation, StubTextToSpeech

            return StubDictation(), StubTextToSpeech()
        case _:
            return None, None
