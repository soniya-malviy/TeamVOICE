// Voice preferences (kept in this browser), plus the mic helpers used by dictation and recording.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type SpeechConfig } from "./api";

export interface VoicePrefs { speaker: string; language: string; pace: number; dictationLanguage: string }
const KEY = "teamvoice.voice";
const DEFAULTS: VoicePrefs = { speaker: "", language: "en-IN", pace: 1, dictationLanguage: "auto" };

export function loadVoicePrefs(): VoicePrefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
}
export function saveVoicePrefs(p: VoicePrefs): void {
  localStorage.setItem(KEY, JSON.stringify(p));
}

export const LANGUAGE_NAMES: Record<string, string> = {
  auto: "Detect automatically",
  "en-IN": "English",
  "hi-IN": "Hindi",
  "bn-IN": "Bengali",
  "gu-IN": "Gujarati",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "od-IN": "Odia",
  "pa-IN": "Punjabi",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
};

let configPromise: Promise<SpeechConfig> | null = null;
export function useSpeechConfig(): SpeechConfig | null {
  const [config, setConfig] = useState<SpeechConfig | null>(null);
  useEffect(() => {
    configPromise ??= api.speechConfig().catch(() => ({ dictation: false, read_aloud: false, provider: null, voices: [], languages: [] }));
    void configPromise.then(setConfig);
  }, []);
  return config;
}

export function pickMime(): string {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

/** Live input level (0..1) from a MediaStream, sampled each animation frame. */
export function useLevel(stream: MediaStream | null): number {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!stream) {
      setLevel(0);
      return;
    }
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / data.length);
      smooth = smooth * 0.8 + Math.min(1, rms * 4) * 0.2;
      setLevel(smooth);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      void ctx.close();
    };
  }, [stream]);
  return level;
}

/** Press to start, press again to stop: records one short clip and returns it. */
export function useClipRecorder(maxSeconds = 28) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const resolver = useRef<((b: Blob | null) => void) | null>(null);
  const timer = useRef<number>(0);

  const stop = useCallback(() => {
    window.clearTimeout(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  const start = useCallback(async (): Promise<Blob | null> => {
    const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const mime = pickMime();
    const rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const done = new Promise<Blob | null>((resolve) => (resolver.current = resolve));
    rec.onstop = () => {
      media.getTracks().forEach((t) => t.stop());
      setStream(null);
      resolver.current?.(parts.length ? new Blob(parts, { type: rec.mimeType || mime }) : null);
    };
    recorder.current = rec;
    rec.start();
    setStream(media);
    timer.current = window.setTimeout(stop, maxSeconds * 1000);
    return done;
  }, [maxSeconds, stop]);

  return { start, stop, stream, recording: stream !== null };
}

/** Plays read-aloud audio for a text, with one player shared by the whole app (starting one stops another). */
let current: { audio: HTMLAudioElement; url: string; key: string } | null = null;
const playListeners = new Set<() => void>();
export function playingKey(): string | null {
  return current?.key ?? null;
}
export function stopPlayback(): void {
  if (current) {
    current.audio.pause();
    URL.revokeObjectURL(current.url);
    current = null;
    playListeners.forEach((l) => l());
  }
}
export async function readAloud(key: string, text: string): Promise<void> {
  stopPlayback();
  const prefs = loadVoicePrefs();
  const blob = await api.synthesize(text.slice(0, 7500), {
    language: prefs.language,
    speaker: prefs.speaker || undefined,
    pace: prefs.pace,
  });
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  current = { audio, url, key };
  audio.onended = () => current?.key === key && stopPlayback();
  playListeners.forEach((l) => l());
  await audio.play();
}
export function usePlaying(): string | null {
  const [key, setKey] = useState(playingKey());
  useEffect(() => {
    const l = () => setKey(playingKey());
    playListeners.add(l);
    return () => void playListeners.delete(l);
  }, []);
  return key;
}
