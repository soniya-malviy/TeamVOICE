import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { IconSearch } from "../components/Icons";
import { MeetingRow } from "../components/MeetingRow";
import { api, type Folder, type Meeting, type SearchHit } from "../lib/api";
import { clock, when } from "../lib/format";

const KIND: Record<SearchHit["kind"], string> = { note: "Your note", transcript: "Transcript", ai_note: "Summary" };

export function Library() {
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folder, setFolder] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => void api.folders().then((r) => setFolders(r.items), () => undefined), []);
  useEffect(() => {
    setMeetings(null);
    api.meetings({ limit: 50, folder_id: folder ?? undefined }).then((r) => setMeetings(r.items), (e) => setError(e.message));
  }, [folder]);
  useEffect(() => {
    if (q.trim().length < 2) return setHits(null);
    const t = window.setTimeout(() => api.search(q.trim()).then((r) => setHits(r.items), (e) => setError(e.message)), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="display display--sm">Meetings</h1>
      </header>
      <label className="search">
        <IconSearch />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search notes, transcripts and summaries" aria-label="Search" />
      </label>

      {hits !== null ? (
        <section aria-live="polite">
          <p className="muted small">{hits.length ? `${hits.length} matches` : `Nothing matches “${q}”.`}</p>
          <ul className="hits">
            {hits.map((h, i) => (
              <li key={i}>
                <Link to={`/m/${h.meeting_id}${h.start_ms != null ? `?t=${h.start_ms}` : ""}`} className="hit">
                  <span className="hit__meta">
                    {h.meeting_title} <span className="muted">{KIND[h.kind]}{h.start_ms != null ? ` at ${clock(h.start_ms)}` : ""}, {when(h.created_at)}</span>
                  </span>
                  <span className="hit__text">{h.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          {folders.length > 0 && (
            <div className="filters" role="group" aria-label="Folder">
              <button className={`chip${folder === null ? " is-on" : ""}`} onClick={() => setFolder(null)} aria-pressed={folder === null}>All</button>
              {folders.map((f) => (
                <button key={f.id} className={`chip${folder === f.id ? " is-on" : ""}`} onClick={() => setFolder(f.id)} aria-pressed={folder === f.id}>
                  {f.name} <span className="muted">{f.meeting_count}</span>
                </button>
              ))}
            </div>
          )}
          {error && <p className="banner banner--error" role="alert">{error}</p>}
          {meetings === null && !error && <div className="skeleton-list" aria-busy="true"><i /><i /><i /><i /></div>}
          {meetings?.length === 0 && <div className="empty"><p>No meetings here yet.</p></div>}
          {meetings && meetings.length > 0 && <ul className="rows">{meetings.map((m) => <MeetingRow key={m.id} m={m} />)}</ul>}
        </>
      )}
    </div>
  );
}
