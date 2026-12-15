// Read-aloud and dictation controls. Both hide themselves when the server has no speech provider.

import { useState } from "react";
import { api } from "../lib/api";
import { loadVoicePrefs, readAloud, stopPlayback, useClipRecorder, useLevel, usePlaying, useSpeechConfig } from "../lib/voice";
import { IconMic, IconSpeaker, IconStop } from "./Icons";

export function ListenButton({ id, text, label = "Listen", compact }: { id: string; text: string; label?: string; compact?: boolean }) {
  const config = useSpeechConfig();
  const playing = usePlaying() === id;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!config?.read_aloud || !text.trim()) return null;

  const toggle = async () => {
    setError(null);
    if (playing) return stopPlayback();
    setLoading(true);
    try {
      await readAloud(id, text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read this aloud");
    } finally {
      setLoading(false);
    }
  };
  return (
    <span className="listen">
      <button
        type="button"
        className={`chip chip--voice${playing ? " is-on" : ""}${compact ? " chip--icon" : ""}`}
        onClick={toggle}
        disabled={loading}
        aria-pressed={playing}
        title={playing ? "Stop reading" : "Read aloud with Sarvam"}
      >
        {playing ? <IconStop width={16} height={16} /> : <IconSpeaker width={16} height={16} />}
        {!compact && <span>{loading ? "Preparing…" : playing ? "Stop" : label}</span>}
        {playing && <span className="eq" aria-hidden><i /><i /><i /></span>}
      </button>
      {error && <span className="inline-error" role="alert">{error}</span>}
    </span>
  );
}

/** Mic button that records a short clip, sends it to /speech/transcribe and hands back the text. */
export function DictateButton({ onText, onError }: { onText: (text: string) => void; onError: (msg: string) => void }) {
  const config = useSpeechConfig();
  const { start, stop, recording, stream } = useClipRecorder();
  const level = useLevel(stream);
  const [busy, setBusy] = useState(false);
  if (!config?.dictation) return null;

  const toggle = async () => {
    if (recording) return stop();
    try {
      const clip = await start();
      if (!clip) return;
      setBusy(true);
      const { text } = await api.transcribeClip(clip, loadVoicePrefs().dictationLanguage);
      if (text) onText(text);
      else onError("Didn't catch that. Try again a little closer to the mic.");
    } catch (e) {
      onError(e instanceof DOMException ? "Allow microphone access to speak your question." : e instanceof Error ? e.message : "Dictation failed");
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={`icon-btn mic${recording ? " is-live" : ""}`}
      onClick={toggle}
      disabled={busy}
      aria-pressed={recording}
      aria-label={recording ? "Stop and transcribe" : "Speak your question"}
      title={recording ? "Stop and transcribe" : "Speak (Sarvam)"}
      style={{ ["--lvl" as string]: level }}
    >
      {busy ? <span className="spinner" /> : recording ? <IconStop /> : <IconMic />}
    </button>
  );
}
