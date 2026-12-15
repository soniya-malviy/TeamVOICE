import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IconChat, IconMic, IconSearch } from "../components/Icons";
import { MeetingRow } from "../components/MeetingRow";
import { Orb } from "../components/Orb";
import { api, type Me, type Meeting } from "../lib/api";
import { greeting } from "../lib/format";
import { useSpeechConfig } from "../lib/voice";

export function Home() {
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const speech = useSpeechConfig();
  const navigate = useNavigate();

  useEffect(() => {
    api.meetings({ limit: 8 }).then((r) => setMeetings(r.items), (e) => setError(e.message));
    api.me().then(setMe, () => undefined);
  }, []);

  const local = me?.email?.split("@")[0]?.split(/[._+-]/)[0];
  const name = local && /^[a-z]{2,}$/i.test(local) ? local : null;
  const processing = meetings?.filter((m) => m.status === "processing").length ?? 0;

  return (
    <div className="page page--home">
      <section className="hello">
        <Orb size={132} state="idle" />
        <div>
          <h1 className="display display--md">
            {greeting()}
            {name ? `, ${name[0].toUpperCase()}${name.slice(1)}` : ""}.
          </h1>
          <p className="lede">
            {processing > 0
              ? `${processing} ${processing === 1 ? "meeting is" : "meetings are"} being turned into notes.`
              : "What are we capturing today?"}
          </p>
        </div>
      </section>

      <form
        className="askbar"
        onSubmit={(e) => {
          e.preventDefault();
          if (question.trim()) navigate(`/ask?q=${encodeURIComponent(question.trim())}`);
        }}
      >
        <IconChat />
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about any meeting… “What did Priya promise on pricing?”"
          aria-label="Ask about your meetings"
        />
        <button className="btn btn--primary btn--sm" disabled={!question.trim()}>Ask</button>
      </form>

      <section className="actions" aria-label="Start something">
        <Link to="/record" className="action action--record">
          <span className="action__icon"><IconMic /></span>
          <span className="action__title">Record a meeting</span>
          <span className="action__desc">Take notes while it records. Speakers get named after.</span>
        </Link>
        <Link to="/ask" className="action">
          <span className="action__icon"><IconChat /></span>
          <span className="action__title">Ask your meetings</span>
          <span className="action__desc">{speech?.dictation ? "Type it or say it, in any Indian language." : "Answers come with the moment they were said."}</span>
        </Link>
        <Link to="/meetings" className="action">
          <span className="action__icon"><IconSearch /></span>
          <span className="action__title">Find a moment</span>
          <span className="action__desc">Search notes, transcripts and summaries at once.</span>
        </Link>
      </section>

      <section>
        <div className="section-head">
          <h2>Recent</h2>
          {meetings && meetings.length > 0 && <Link to="/meetings" className="link">All meetings</Link>}
        </div>
        {error && <p className="banner banner--error" role="alert">{error}</p>}
        {meetings === null && !error && <div className="skeleton-list" aria-busy="true"><i /><i /><i /></div>}
        {meetings?.length === 0 && (
          <div className="empty">
            <p>No meetings yet. Your first recording lands here with notes, a transcript and who said what.</p>
            <Link to="/record" className="btn btn--primary">Record your first meeting</Link>
          </div>
        )}
        {meetings && meetings.length > 0 && (
          <ul className="rows">
            {meetings.map((m) => <MeetingRow key={m.id} m={m} />)}
          </ul>
        )}
      </section>
    </div>
  );
}
