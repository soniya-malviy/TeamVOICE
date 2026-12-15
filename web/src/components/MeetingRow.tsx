import { Link } from "react-router-dom";
import type { Meeting } from "../lib/api";
import { languageNames, when } from "../lib/format";

const STATUS: Record<Meeting["status"], string> = {
  draft: "Draft",
  recording: "Recording",
  processing: "Processing",
  ready: "Notes ready",
  failed: "Needs attention",
};


export function MeetingRow({ m }: { m: Meeting }) {
  const langs = languageNames(m.languages).slice(0, 2);
  return (
    <li>
      <Link to={`/m/${m.id}`} className="row">
        <span className={`row__dot row__dot--${m.status}`} aria-hidden />
        <span className="row__main">
          <span className="row__title">{m.title}</span>
          <span className="row__meta">
            {when(m.started_at ?? m.created_at)}
            {langs.length > 0 && <span className="row__langs">{langs.join(" + ")}</span>}
          </span>
        </span>
        <span className={`status status--${m.status}`}>{STATUS[m.status]}</span>
      </Link>
    </li>
  );
}
