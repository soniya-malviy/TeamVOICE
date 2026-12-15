import type { Stage } from "./api";

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

export function when(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: "long" })}, ${time}`;
  return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? "Working late" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export const STAGE_LABEL: Record<Stage, string> = {
  draft: "Not recorded",
  recording: "Recording",
  transcribing: "Transcribing",
  identifying_speakers: "Naming speakers",
  enhancing: "Writing notes",
  ready: "Notes ready",
  failed: "Needs attention",
};

export const PIPELINE: Stage[] = ["transcribing", "identifying_speakers", "enhancing", "ready"];

export function uuid(): string {
  return crypto.randomUUID();
}

const LANG: Record<string, string> = {
  hi: "Hindi", en: "English", ta: "Tamil", te: "Telugu", bn: "Bengali", mr: "Marathi", kn: "Kannada",
  ml: "Malayalam", gu: "Gujarati", pa: "Punjabi", od: "Odia", or: "Odia", ur: "Urdu", as: "Assamese",
};
export function languageNames(codes: string[]): string[] {
  return [...new Set(codes.map((c) => LANG[c.split("-")[0].toLowerCase()] ?? c))];
}
