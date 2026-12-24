import { TaskRow } from "../components/TaskRow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { IconBack, IconChat, IconPencil, IconTrash } from "../components/Icons";
import { Orb } from "../components/Orb";
import { ListenButton } from "../components/Voice";
import { api, type Enhanced, type Evidence, type MeetingDetail, type Speaker } from "../lib/api";
import { PIPELINE, STAGE_LABEL, clock, languageNames, when } from "../lib/format";

const SPEAKER_HUES = [148, 32, 205, 280, 0, 95, 330, 180];

function speakerName(speakers: Speaker[], label: number): string {
  return speakers.find((s) => s.label === label)?.name ?? `Speaker ${label + 1}`;
}

function summaryText(e: Enhanced): string {
  const parts = [e.tldr];
  if (e.decisions.length) parts.push(`Decisions. ${e.decisions.join(". ")}.`);
  if (e.action_items.length)
    parts.push(`Action items. ${e.action_items.map((a) => `${a.owner ? `${a.owner}: ` : ""}${a.task}`).join(". ")}.`);
  return parts.join("\n\n");
}

export function MeetingPage() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"notes" | "transcript">(params.get("t") ? "transcript" : "notes");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);

  const load = useCallback(() => api.meeting(id).then(setDetail, (e) => setError(e.message)), [id]);
  useEffect(() => void load(), [load]);

  const busy = detail && !["ready", "failed", "draft"].includes(detail.stage);
  useEffect(() => {
    if (!busy) return;
    const t = window.setInterval(load, 4000);
    return () => window.clearInterval(t);
  }, [busy, load]);

  useEffect(() => {
    if (detail?.audio.available && !audioUrl) api.audio(id).then((a) => setAudioUrl(a.url), () => undefined);
  }, [detail?.audio.available, audioUrl, id]);

  const seek = (ms: number) => {
    if (!audio.current) return;
    audio.current.currentTime = ms / 1000;
    void audio.current.play();
  };
  useEffect(() => {
    const t = Number(params.get("t"));
    if (audioUrl && t) seek(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl]);

  if (error) return <div className="page"><p className="banner banner--error" role="alert">{error}</p></div>;
  if (!detail) return <div className="page"><div className="skeleton-list" aria-busy="true"><i /><i /><i /></div></div>;

  const { meeting, enhanced, stage } = detail;
  const remove = async () => {
    if (!window.confirm(`Delete “${meeting.title}”? Notes, transcript and audio are removed for good.`)) return;
    await api.deleteMeeting(id);
    navigate("/", { replace: true });
  };

  return (
    <div className="page meeting">
      <header className="meeting__head">
        <Link to="/meetings" className="icon-btn" aria-label="Back to meetings"><IconBack /></Link>
        <div className="meeting__titles">
          <h1 className="display display--sm">{enhanced?.title || meeting.title}</h1>
          <p className="muted small">
            {when(meeting.started_at ?? meeting.created_at)}
            {meeting.languages.length > 0 && `, spoken in ${languageNames(meeting.languages).join(" and ")}`}
          </p>
        </div>
        <div className="meeting__tools">
          <Link to={`/ask?meeting=${id}&title=${encodeURIComponent(meeting.title)}`} className="chip"><IconChat width={16} height={16} /> Ask</Link>
          <button className="icon-btn icon-btn--danger" onClick={remove} aria-label="Delete meeting"><IconTrash /></button>
        </div>
      </header>

      {stage === "ready" && detail.transcript.length > 0 && (
        <button className="chip" disabled={refreshing} onClick={async () => {
          if (!window.confirm("Regenerate AI notes and tasks from this transcript? This replaces the AI summary and unedited actions. Edited and checked tasks are kept.")) return;
          setRefreshing(true);
          try {
            await api.refreshNotes(id);
            await load();
          } catch (e) {
            window.alert(e instanceof Error ? e.message : "Could not refresh notes.");
          } finally {
            setRefreshing(false);
          }
        }}>Refresh notes and tasks</button>
      )}

      {stage !== "ready" && <Progress detail={detail} />}

      {audioUrl && (
        <audio ref={audio} className="player" src={audioUrl} controls preload="metadata">
          Your browser can't play this recording.
        </audio>
      )}

      {(enhanced || detail.transcript.length > 0) && (
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "notes"} className={tab === "notes" ? "is-on" : ""} onClick={() => setTab("notes")}>Notes</button>
          <button role="tab" aria-selected={tab === "transcript"} className={tab === "transcript" ? "is-on" : ""} onClick={() => setTab("transcript")}>
            Transcript <span className="muted">{detail.transcript.length}</span>
          </button>
        </div>
      )}

      {tab === "notes" ? <Notes onSaved={load} detail={detail} onSeek={audioUrl ? seek : undefined} /> : <Transcript detail={detail} onSeek={audioUrl ? seek : undefined} onRenamed={load} />}
    </div>
  );
}

function Progress({ detail }: { detail: MeetingDetail }) {
  const { stage } = detail;
  if (stage === "failed") {
    const err = detail.jobs.find((j) => j.status === "failed")?.last_error;
    return (
      <div className="banner banner--error" role="alert">
        Processing stopped{err ? `: ${err}` : "."} Check the API logs, then reprocess from the API docs.
      </div>
    );
  }
  if (stage === "draft" || stage === "recording") return <div className="banner">This meeting has no finished recording yet.</div>;
  const at = PIPELINE.indexOf(stage);
  return (
    <section className="progress" aria-live="polite">
      <Orb size={56} state="thinking" />
      <div className="progress__body">
        <p className="progress__now">{STAGE_LABEL[stage]}…</p>
        <ol className="progress__steps">
          {PIPELINE.slice(0, 3).map((s, i) => (
            <li key={s} className={i < at ? "is-done" : i === at ? "is-now" : ""}>{STAGE_LABEL[s]}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Stamp({ ev, onSeek }: { ev: Evidence[]; onSeek?: (ms: number) => void }) {
  if (!ev.length) return null;
  return (
    <button className="stamp" onClick={() => onSeek?.(ev[0].start_ms)} disabled={!onSeek} title={onSeek ? "Play this moment" : undefined}>
      {clock(ev[0].start_ms)}
    </button>
  );
}

function Notes({ detail, onSeek, onSaved }: { onSaved: () => void; detail: MeetingDetail; onSeek?: (ms: number) => void }) {
  const e = detail.enhanced;
  if (!e) {
    return detail.notes.length ? (
      <section className="prose">
        <h2>Your notes</h2>
        <ul className="plain">{detail.notes.map((n) => <li key={n.id}><span className="t">{clock(n.t_ms ?? 0)}</span> {n.text}</li>)}</ul>
      </section>
    ) : null;
  }
  return (
    <article className="prose">
      <section className="tldr">
        <div className="tldr__head">
          <h2>In short</h2>
          <ListenButton id={`summary-${detail.meeting.id}`} text={summaryText(e)} label="Listen to summary" />
        </div>
        <p>{e.tldr}</p>
      </section>

      {e.action_items.length > 0 && (
        <section>
          <h2>Action items</h2>
          <ul className="todos">
            {e.action_items.map((a, i) => (
              <li key={i}>
                <TaskRow meeting={detail.meeting} item={a} index={i} onSaved={onSaved} />
                <Stamp ev={a.evidence} onSeek={onSeek} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {e.decisions.length > 0 && (
        <section>
          <h2>Decisions</h2>
          <ul className="plain">{e.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </section>
      )}

      {e.sections.map((s, i) => (
        <section key={i}>
          <h2>{s.heading}</h2>
          <ul className="blocks">
            {s.blocks.map((b, j) => (
              <li key={j} className={`block block--${b.source}`}>
                <span>{b.text}</span>
                <Stamp ev={b.evidence} onSeek={onSeek} />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {e.open_questions.length > 0 && (
        <section>
          <h2>Still open</h2>
          <ul className="plain">{e.open_questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </section>
      )}
      <p className="legend"><span className="legend__you" /> Your lines <span className="legend__ai" /> Added from the transcript</p>
    </article>
  );
}

function Transcript({ detail, onSeek, onRenamed }: { detail: MeetingDetail; onSeek?: (ms: number) => void; onRenamed: () => void }) {
  const labels = useMemo(() => [...new Set(detail.transcript.map((s) => s.speaker))].sort((a, b) => a - b), [detail.transcript]);
  if (!detail.transcript.length) return <p className="muted">The transcript appears here once transcription finishes.</p>;
  return (
    <section>
      <div className="speakers" aria-label="Speakers">
        {labels.map((l) => <SpeakerChip key={l} meetingId={detail.meeting.id} label={l} speakers={detail.speakers} onSaved={onRenamed} />)}
      </div>
      <ol className="segments">
        {detail.transcript.map((s, i) => (
          <li key={i} className="segment" style={{ ["--hue" as string]: SPEAKER_HUES[s.speaker % SPEAKER_HUES.length] }}>
            <button className="segment__meta" onClick={() => onSeek?.(s.start_ms)} disabled={!onSeek}>
              <span className="segment__who">{speakerName(detail.speakers, s.speaker)}</span>
              <span className="t">{clock(s.start_ms)}</span>
            </button>
            <p className="segment__text">{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function SpeakerChip({ meetingId, label, speakers, onSaved }: { meetingId: string; label: number; speakers: Speaker[]; onSaved: () => void }) {
  const sp = speakers.find((s) => s.label === label);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(sp?.name ?? "");
  const save = async () => {
    if (name.trim()) await api.confirmSpeaker(meetingId, label, name.trim());
    setEditing(false);
    onSaved();
  };
  return (
    <span className="speaker" style={{ ["--hue" as string]: SPEAKER_HUES[label % SPEAKER_HUES.length] }}>
      <span className="speaker__dot" aria-hidden />
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus onBlur={save} aria-label={`Name for speaker ${label + 1}`} />
        </form>
      ) : (
        <button onClick={() => setEditing(true)} title="Rename speaker">
          {sp?.name ?? `Speaker ${label + 1}`}
          {sp && !sp.confirmed && sp.name && <span className="muted"> (guess)</span>}
          <IconPencil width={13} height={13} />
        </button>
      )}
    </span>
  );
}
