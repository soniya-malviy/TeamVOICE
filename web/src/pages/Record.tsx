import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IconBack, IconMic, IconPause, IconPlay, IconStop, IconTrash } from "../components/Icons";
import { Orb } from "../components/Orb";
import { api, uploadChunk, type Folder, type NoteLine, type Template } from "../lib/api";
import { clock, uuid } from "../lib/format";
import { SegmentRecorder } from "../lib/recorder";
import { useLevel } from "../lib/voice";

const TEMPLATES: { value: Template; label: string }[] = [
  { value: "general", label: "General meeting" },
  { value: "one_on_one", label: "One-on-one" },
  { value: "sales", label: "Sales call" },
  { value: "interview", label: "Interview" },
  { value: "lecture", label: "Lecture" },
];

type Phase = "setup" | "recording" | "finishing";

export function Record() {
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>("setup");
  const [title, setTitle] = useState("");
  const [template, setTemplate] = useState<Template>("general");
  const [folderId, setFolderId] = useState<string>("");
  const [folders, setFolders] = useState<Folder[]>([]);
  const [meetingId, setMeetingId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [lines, setLines] = useState<NoteLine[]>([]);
  const [draft, setDraft] = useState("");
  const [uploads, setUploads] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const level = useLevel(paused ? null : stream);

  const recorder = useRef<SegmentRecorder | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const uploadFailed = useRef(false);
  const notesTimer = useRef(0);

  useEffect(() => void api.folders().then((r) => setFolders(r.items), () => undefined), []);
  useEffect(() => {
    if (phase !== "recording") return;
    const t = window.setInterval(() => setElapsed(recorder.current?.elapsed() ?? 0), 250);
    return () => window.clearInterval(t);
  }, [phase]);
  useEffect(() => () => void recorder.current?.stop(), []);
  useEffect(() => {
    if (phase !== "recording") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  const enqueueUpload = (id: string) => (blob: Blob, seq: number) => {
    setUploads((u) => ({ ...u, total: u.total + 1 }));
    queue.current = queue.current.then(async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await uploadChunk(id, seq, blob);
          setUploads((u) => ({ ...u, done: u.done + 1 }));
          return;
        } catch (e) {
          if (attempt === 2) {
            uploadFailed.current = true;
            setError(e instanceof Error ? e.message : "An upload failed");
          } else await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
      }
    });
  };

  const start = async () => {
    setError(null);
    try {
      const meeting = await api.createMeeting({
        title: title.trim() || `Meeting, ${new Date().toLocaleDateString([], { day: "numeric", month: "short" })}`,
        template,
        folder_id: folderId || null,
      });
      setMeetingId(meeting.id);
      const rec = new SegmentRecorder({ onSegment: enqueueUpload(meeting.id) });
      await rec.start();
      recorder.current = rec;
      setStream(rec.stream);
      setPhase("recording");
    } catch (e) {
      setError(
        e instanceof DOMException
          ? "TeamVoice needs microphone access. Allow it in your browser's site settings, then try again."
          : e instanceof Error ? e.message : "Couldn't start recording",
      );
    }
  };

  const saveNotes = (next: NoteLine[]) => {
    window.clearTimeout(notesTimer.current);
    if (!meetingId) return;
    notesTimer.current = window.setTimeout(() => void api.saveNotes(meetingId, next).catch(() => undefined), 800);
  };

  const addLine = () => {
    const text = draft.trim();
    if (!text) return;
    const next = [...lines, { id: uuid(), position: lines.length, text, t_ms: Math.round(recorder.current?.elapsed() ?? 0) }];
    setLines(next);
    setDraft("");
    saveNotes(next);
  };

  const togglePause = () => {
    if (!recorder.current) return;
    if (paused) recorder.current.resume();
    else recorder.current.pause();
    setPaused(!paused);
  };

  const finish = async () => {
    const rec = recorder.current;
    if (!meetingId || !rec) return;
    setPhase("finishing");
    await rec.stop();
    setStream(null);
    window.clearTimeout(notesTimer.current);
    try {
      const finalLines = draft.trim()
        ? [...lines, { id: uuid(), position: lines.length, text: draft.trim(), t_ms: Math.round(rec.elapsed()) }]
        : lines;
      setLines(finalLines);
      setDraft("");
      await api.saveNotes(meetingId, finalLines);
      await queue.current;
      if (uploadFailed.current) throw new Error("Some audio didn't upload, so the meeting can't be processed yet.");
      await api.finish(meetingId);
      navigate(`/m/${meetingId}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't finish the meeting");
      setPhase("recording");
    }
  };

  const discard = async () => {
    if (!window.confirm("Discard this recording? The audio and notes are deleted.")) return;
    await recorder.current?.stop();
    if (meetingId) await api.deleteMeeting(meetingId).catch(() => undefined);
    navigate("/", { replace: true });
  };

  if (phase === "setup") {
    return (
      <div className="page page--narrow record-setup">
        <button className="icon-btn" onClick={() => navigate(-1)} aria-label="Back"><IconBack /></button>
        <Orb size={150} />
        <h1 className="display display--sm">New recording</h1>
        <p className="muted">
          Speak in any mix of Indian languages and English. Type the lines that matter to you; TeamVoice fills in the
          rest once you stop.
        </p>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Client strategy call" autoFocus />
          </label>
          <div className="field-row">
            <label className="field">
              <span>Kind</span>
              <select value={template} onChange={(e) => setTemplate(e.target.value as Template)}>
                {TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Folder</span>
              <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                <option value="">None</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          </div>
          <p className="hint">Get consent from everyone before you record.</p>
          {error && <p className="banner banner--error" role="alert">{error}</p>}
          <button className="btn btn--record"><IconMic /> Start recording</button>
        </form>
      </div>
    );
  }

  return (
    <div className="recording">
      <header className="recording__head">
        <div>
          <h1 className="recording__title">{title.trim() || "Untitled meeting"}</h1>
          <p className="muted small">
            {uploads.total > 0 ? `${uploads.done} of ${uploads.total} parts saved` : "Audio saves every minute"}
          </p>
        </div>
        <button className="icon-btn icon-btn--danger" onClick={discard} aria-label="Discard recording" disabled={phase === "finishing"}>
          <IconTrash />
        </button>
      </header>

      <section className="notepad" aria-label="Your notes">
        {lines.length === 0 && <p className="notepad__empty">Type a line and press Enter. Each one is pinned to this moment in the recording.</p>}
        <ol className="notepad__lines">
          {lines.map((l) => (
            <li key={l.id}>
              <span className="t">{clock(l.t_ms ?? 0)}</span>
              <span>{l.text}</span>
            </li>
          ))}
        </ol>
        <form onSubmit={(e) => { e.preventDefault(); addLine(); }} className="notepad__input">
          <span className="t">{clock(elapsed)}</span>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write what matters…" aria-label="New note line" autoFocus />
        </form>
      </section>

      {error && <p className="banner banner--error" role="alert">{error}</p>}

      <footer className="deck">
        <div className="deck__orb">
          <Orb size={64} level={level} state={paused ? "idle" : "listening"} />
        </div>
        <div className="deck__time">
          <span className="deck__clock" aria-live="off">{clock(elapsed)}</span>
          <span className={`deck__state${paused ? "" : " is-live"}`}>{phase === "finishing" ? "Saving…" : paused ? "Paused" : "Recording"}</span>
        </div>
        <Wave level={paused ? 0 : level} />
        <button className="deck__btn" onClick={togglePause} disabled={phase === "finishing"} aria-label={paused ? "Resume" : "Pause"}>
          {paused ? <IconPlay /> : <IconPause />}
        </button>
        <button className="deck__btn deck__btn--stop" onClick={finish} disabled={phase === "finishing"}>
          {phase === "finishing" ? <span className="spinner" /> : <IconStop />} <span>Stop & get notes</span>
        </button>
      </footer>
    </div>
  );
}

/** A rolling level meter: recent input levels as bars. */
function Wave({ level }: { level: number }) {
  const [bars, setBars] = useState<number[]>(() => Array(36).fill(0.04));
  useEffect(() => {
    const t = window.setInterval(() => setBars((b) => [...b.slice(1), Math.max(0.04, level)]), 90);
    return () => window.clearInterval(t);
  }, [level]);
  return (
    <div className="wave" aria-hidden>
      {bars.map((v, i) => <i key={i} style={{ transform: `scaleY(${v})` }} />)}
    </div>
  );
}
