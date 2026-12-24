import { useState } from "react";
import { api, type ActionItem, type Meeting } from "../lib/api";
import { IconPencil } from "./Icons";

export function localDay(d: Date) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

function fields(due: string | null, meeting: Meeting) {
  const match = due?.trim().match(/^(today|tomorrow|\d{4}-\d\d-\d\d)?(?:\s*(?:at\s+|T)?(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?)?$/i);
  if (!match) return { date: "", time: "" };
  let date = match[1] || "";
  if (/today|tomorrow/i.test(date)) {
    const d = new Date(meeting.started_at || meeting.created_at);
    if (/tomorrow/i.test(date)) d.setDate(d.getDate() + 1);
    date = localDay(d);
  }
  const hour = match[4] ? Number(match[2]) % 12 + (/pm/i.test(match[4]) ? 12 : 0) : Number(match[2]);
  const time = hour < 24 ? String(hour).padStart(2, "0") + ":" + (match[3] || "00") : "";
  return { date, time };
}

type Props = { item: ActionItem; meeting: Meeting; index: number; onSaved: (item: ActionItem) => void };

export function TaskRow({ item, meeting, index, onSaved }: Props) {
  const [draft, setDraft] = useState<null | { task: string; owner: string; date: string; time: string; changed: boolean }>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const initial = fields(item.due, meeting);
  async function save(next: ActionItem) {
    setBusy(true);
    setError("");
    try {
      const updated = await api.updateTask(meeting.id, index, item, next);
      setDraft(null);
      onSaved(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save this task.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="task-row">
      {draft ? (
        <form className="task-edit" onSubmit={e => {
          e.preventDefault();
          const due = draft.changed ? [draft.date, draft.time].filter(Boolean).join(" ") || null : item.due;
          void save({ ...item, task: draft.task, owner: draft.owner || null, due });
        }}>
          <label className="field">Task name<input autoFocus required value={draft.task} onChange={e => setDraft({ ...draft, task: e.target.value })} /></label>
          <label className="field">Assignee<input placeholder="Unassigned" value={draft.owner} onChange={e => setDraft({ ...draft, owner: e.target.value })} /></label>
          <div className="task-dates">
            <label className="field">Due date<input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value, changed: true })} /></label>
            <label className="field">Due time<input type="time" value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value, changed: true })} /></label>
          </div>
          {item.due && !draft.changed && <small>Current deadline · {item.due}</small>}
          <div className="task-buttons">
            <button className="btn btn--primary btn--sm" disabled={busy || !draft.task.trim()}>Save</button>
            <button type="button" className="chip" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
            <button type="button" className="chip" disabled={busy} onClick={() => setDraft({ ...draft, date: "", time: "", changed: true })}>Clear deadline</button>
          </div>
        </form>
      ) : (
        <div className="task-line">
          <input type="checkbox" checked={item.completed} disabled={busy} aria-label={`Mark ${item.task} ${item.completed ? "incomplete" : "complete"}`}
            onChange={e => void save({ ...item, completed: e.target.checked })} />
          <div>
            <strong>{item.task}</strong>
            <small>{item.owner || "Unassigned"}{item.due && <span>Due {[initial.date, initial.time].filter(Boolean).join(" ") || item.due}</span>}</small>
          </div>
          <button type="button" className="chip" disabled={busy} onClick={() => setDraft({ ...initial, task: item.task, owner: item.owner || "", changed: false })}>
            <IconPencil width={14} height={14} /> Edit
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
