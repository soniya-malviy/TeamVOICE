// Typed client for the TeamVoice API. Every call carries the signed-in user's bearer token.

import { getToken, signOut } from "./auth";

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") || "http://localhost:8000";

export type Stage = "draft" | "recording" | "transcribing" | "identifying_speakers" | "enhancing" | "ready" | "failed";
export type MeetingStatus = "draft" | "recording" | "processing" | "ready" | "failed";
export type Template = "general" | "one_on_one" | "sales" | "interview" | "lecture";

export interface Meeting {
  id: string;
  title: string;
  template: Template;
  status: MeetingStatus;
  attendees: { email: string | null; name: string | null }[];
  languages: string[];
  folder_id: string | null;
  started_at: string | null;
  created_at: string;
  updated_at: string;
}
export interface NoteLine { id: string; position: number; text: string; t_ms: number | null; updated_at?: string }
export interface Segment { speaker: number; start_ms: number; end_ms: number; text: string }
export interface Speaker { label: number; name: string | null; attendee_email: string | null; confirmed: boolean }
export interface Evidence { start_ms: number; end_ms: number }
export interface ActionItem {
  task: string; owner: string | null; due: string | null; evidence: Evidence[];
  completed: boolean; edited: boolean;
}
export interface Enhanced {
  title: string;
  tldr: string;
  sections: { heading: string; blocks: { source: "user" | "ai"; text: string; evidence: Evidence[] }[] }[];
  action_items: ActionItem[];
  decisions: string[];
  open_questions: string[];
}
export interface Job { id: string; kind: "transcribe" | "speakers" | "enhance"; status: string; attempts: number; last_error: string | null }
export interface MeetingDetail {
  meeting: Meeting;
  stage: Stage;
  notes: NoteLine[];
  transcript: Segment[];
  speakers: Speaker[];
  enhanced: Enhanced | null;
  jobs: Job[];
  audio: { available: boolean; expires_at: string | null };
}
export interface Folder { id: string; name: string; icon: string | null; vocabulary: string[]; meeting_count?: number }
export interface SearchHit {
  kind: "note" | "transcript" | "ai_note";
  meeting_id: string;
  meeting_title: string;
  text: string;
  start_ms: number | null;
  speaker: number | null;
  created_at: string;
}
export interface AskAnswer {
  answer: string;
  citations: { meeting_id: string; meeting_title: string; start_ms: number | null; text: string }[];
  followups: string[];
}
export interface SpeechConfig { dictation: boolean; read_aloud: boolean; provider: string | null; voices: string[]; languages: string[] }
export interface Me { user_id: string; email: string | null; meeting_count: number; folder_count: number; audio_retention_days: number }

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await getToken();
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, `Can't reach the TeamVoice API at ${API_URL}. Check that it's running.`);
  }
  if (res.status === 401) {
    await signOut();
    throw new ApiError(401, "Your session ended. Sign in again.");
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? (typeof body?.detail === "string" ? body.detail : message);
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, message);
  }
  return res;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await request(path, init);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  updateTask: (id: string, index: number, previous: ActionItem, next: ActionItem) =>
    json<ActionItem>(`/meetings/${id}/tasks/${index}`, {
      method: "PUT", body: JSON.stringify({ previous, task: next.task, owner: next.owner, due: next.due, completed: next.completed }),
    }),
  refreshNotes: (id: string) => json<Job>(`/meetings/${id}/reprocess`, { method: "POST", body: JSON.stringify({ kind: "enhance" }) }),
  tasks: () => json<{ meeting: Meeting; notes: Enhanced }[]>("/meetings/tasks"),
  me: () => json<Me>("/me"),
  meetings: (params: { limit?: number; folder_id?: string } = {}) => {
    const q = new URLSearchParams({ limit: String(params.limit ?? 30), ...(params.folder_id ? { folder_id: params.folder_id } : {}) });
    return json<{ items: Meeting[]; next_before: string | null }>(`/meetings?${q}`);
  },
  meeting: (id: string) => json<MeetingDetail>(`/meetings/${id}`),
  createMeeting: (body: { title: string; template?: Template; folder_id?: string | null }) =>
    json<Meeting>("/meetings", { method: "POST", body: JSON.stringify(body) }),
  deleteMeeting: (id: string) => json<void>(`/meetings/${id}`, { method: "DELETE" }),
  saveNotes: (id: string, lines: NoteLine[]) =>
    json<{ lines: NoteLine[] }>(`/meetings/${id}/notes`, {
      method: "PUT",
      body: JSON.stringify({ lines: lines.map(({ id, position, text, t_ms }) => ({ id, position, text, t_ms })) }),
    }),
  startChunk: (id: string, seq: number, mime_type: string, byte_size: number) =>
    json<{ chunk_id: string; upload: { url: string; path: string } }>(`/meetings/${id}/chunks`, {
      method: "POST",
      body: JSON.stringify({ seq, mime_type, byte_size }),
    }),
  chunkUploaded: (id: string, chunkId: string) => json(`/meetings/${id}/chunks/${chunkId}/uploaded`, { method: "POST" }),
  finish: (id: string) => json(`/meetings/${id}/finish`, { method: "POST" }),
  confirmSpeaker: (id: string, label: number, name: string) =>
    json<Speaker>(`/meetings/${id}/speakers/${label}`, { method: "PUT", body: JSON.stringify({ name }) }),
  audio: (id: string) => json<{ url: string; duration_ms: number | null }>(`/meetings/${id}/audio`),
  folders: () => json<{ items: Folder[] }>("/folders"),
  search: (q: string) => json<{ items: SearchHit[] }>(`/search?${new URLSearchParams({ q, limit: "20" })}`),
  ask: (question: string, scope: { meeting_id?: string; folder_id?: string } = {}) =>
    json<AskAnswer>("/ask", { method: "POST", body: JSON.stringify({ question, ...scope }) }),
  speechConfig: () => json<SpeechConfig>("/speech/config"),
  transcribeClip: async (audio: Blob, language?: string) => {
    const q = language && language !== "auto" ? `?language=${encodeURIComponent(language)}` : "";
    return json<{ text: string; language: string | null }>(`/speech/transcribe${q}`, {
      method: "POST",
      body: audio,
      headers: { "Content-Type": audio.type || "audio/webm" },
    });
  },
  synthesize: async (text: string, opts: { language?: string; speaker?: string; pace?: number }) => {
    const res = await request("/speech/synthesize", { method: "POST", body: JSON.stringify({ text, ...opts }) });
    return res.blob();
  },
  exportUrl: () => `${API_URL}/me/export`,
  exportData: async () => (await request("/me/export")).blob(),
  deleteAccount: () => json<void>("/me", { method: "DELETE" }),
};

/** Uploads one recorded segment straight to storage through the signed URL the API hands out. */
export async function uploadChunk(meetingId: string, seq: number, blob: Blob): Promise<void> {
  const mime = blob.type || "audio/webm";
  const { chunk_id, upload } = await api.startChunk(meetingId, seq, mime, blob.size);
  const put = await fetch(upload.url, { method: "PUT", body: blob, headers: { "Content-Type": mime, "x-upsert": "true" } });
  if (!put.ok) throw new ApiError(put.status, `Upload of part ${seq + 1} failed (${put.status})`);
  await api.chunkUploaded(meetingId, chunk_id);
}
