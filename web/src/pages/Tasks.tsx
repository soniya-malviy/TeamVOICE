import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { localDay, TaskRow } from "../components/TaskRow";
import { api, type Meeting } from "../lib/api";
import { clock } from "../lib/format";

const recorded = (m: Meeting) => new Date(m.started_at || m.created_at);

export function Tasks() {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.tasks>>>();
  const [error, setError] = useState("");
  const [points, setPoints] = useState(false);
  const [owner, setOwner] = useState("");
  const [meetingId, setMeetingId] = useState("");
  const [day, setDay] = useState("");
  useEffect(() => {
    api.tasks().then(setData, e => setError(e.message));
  }, []);

  const meetings = data ?? [];
  const owners = [...new Set(meetings.flatMap(({ notes }) =>
    notes.action_items.map(a => a.owner?.trim() || "Unassigned")
  ))].sort();
  const groups = meetings.filter(({ meeting }) =>
    (!meetingId || meeting.id === meetingId) && (!day || localDay(recorded(meeting)) === day)
  ).map(({ meeting, notes }) => ({
    meeting, title: notes.title || meeting.title || "Untitled meeting",
    actions: notes.action_items.map((item, index) => ({ item, index }))
      .filter(({ item }) => !owner || (item.owner?.trim() || "Unassigned") === owner),
    discussion: [
      ...notes.decisions.map(text => ({ label: "Decision", text, time: undefined })),
      ...notes.open_questions.map(text => ({ label: "Open question", text, time: undefined })),
      ...notes.sections.flatMap(s => s.blocks.map(b => ({
        label: s.heading, text: b.text, time: b.evidence[0]?.start_ms
      }))),
    ],
  })).filter(g => points ? g.discussion.length : g.actions.length);
  const filtered = meetingId || day || (!points && owner);

  return (
    <div className="page">
      <header className="page-head"><h1 className="display display--md">Tasks</h1></header>
      <div className="tabs">
        <button aria-pressed={!points} className={!points ? "is-on" : ""} onClick={() => setPoints(false)}>Actions</button>
        <button aria-pressed={points} className={points ? "is-on" : ""} onClick={() => setPoints(true)}>Discussion points</button>
      </div>
      <div className="task-filters">
        <label className="field">Meeting name
          <select value={meetingId} onChange={e => setMeetingId(e.target.value)}>
            <option value="">All meetings</option>
            {meetings.map(({ meeting: m, notes }) => <option key={m.id} value={m.id}>
              {notes.title || m.title || "Untitled meeting"} · {recorded(m).toLocaleString()}
            </option>)}
          </select>
        </label>
        <label className="field">Meeting date<input type="date" value={day} onChange={e => setDay(e.target.value)} /></label>
        {!points && <label className="field">Assignee
          <select value={owner} onChange={e => setOwner(e.target.value)}>
            <option value="">All assignees</option>
            {owners.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>}
        {filtered && <button className="chip" onClick={() => { setOwner(""); setDay(""); setMeetingId(""); }}>Clear filters</button>}
      </div>
      {error ? <p role="alert">{error}</p> : !data ? <p>Loading meetings…</p> :
        !groups.length ? <p className="muted">
          No {points ? "discussion points" : "actions"} {filtered ? "match these filters." : "found in processed meetings yet."}
        </p> : groups.map(({ meeting, title, actions, discussion }) => (
          <section key={meeting.id} className="task-group">
            <h2><Link to={`/m/${meeting.id}`}>{title}</Link></h2>
            <p className="muted small">{recorded(meeting).toLocaleString()}
              {!points && ` · ${actions.filter(a => a.item.completed).length} of ${actions.length} complete`}
            </p>
            {points ? discussion.map((p, i) => (
              <article className="task-card" key={i}>
                <small>{p.label}</small><strong>{p.text}</strong>
                {p.time != null && <Link className="task-source" to={`/m/${meeting.id}?t=${p.time}`}>Transcript · {clock(p.time)}</Link>}
              </article>
            )) : actions.map(({ item, index }) => (
              <article className="task-card" key={index}>
                <TaskRow item={item} meeting={meeting} index={index} onSaved={updated => {
                  setData(rows => rows?.map(row => row.meeting.id !== meeting.id ? row : {
                    ...row, notes: { ...row.notes, action_items: row.notes.action_items.map((a, i) => i === index ? updated : a) }
                  }));
                  if (owner && (updated.owner || "Unassigned") !== owner) setOwner("");
                }} />
                {item.evidence.length > 0 && <Link className="task-source" to={`/m/${meeting.id}?t=${item.evidence[0].start_ms}`}>
                  Transcript · {clock(item.evidence[0].start_ms)}
                </Link>}
              </article>
            ))}
          </section>
        ))}
    </div>
  );
}
