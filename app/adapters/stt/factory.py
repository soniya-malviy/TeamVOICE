from app.config import Settings
from app.ports.providers import SpeechToText


def build_speech_to_text(settings: Settings) -> SpeechToText:
    match settings.stt_provider:
        case "deepgram":
            from app.adapters.stt.deepgram import DeepgramSpeechToText

            return DeepgramSpeechToText(settings.deepgram_api_key.get_secret_value(), language=settings.stt_language)
        case "groq":
            from app.adapters.stt.groq_whisper import GroqWhisperSpeechToText

            return GroqWhisperSpeechToText(settings.groq_api_key.get_secret_value())
        case "sarvam":
            from app.adapters.stt.sarvam import SarvamSpeechToText

            return SarvamSpeechToText(
                settings.sarvam_api_key.get_secret_value(),
                model=settings.sarvam_stt_model,
                language=settings.sarvam_stt_language,
                mode=settings.sarvam_stt_mode,
                # Finish before the job runner would treat the transcribe job as stale and hand it to another worker.
                max_wait_s=max(120.0, settings.job_stale_after_s - 120.0),
            )
        case "fake":
            from app.adapters.stt.stub import StubSpeechToText

            return StubSpeechToText()
