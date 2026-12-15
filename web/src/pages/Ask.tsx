import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { IconSend, IconSpark } from "../components/Icons";
import { Orb } from "../components/Orb";
import { DictateButton, ListenButton } from "../components/Voice";
import { api, type AskAnswer } from "../lib/api";
import { clock } from "../lib/format";

interface Turn { id: number; question: string; answer?: AskAnswer; error?: string }

const STARTERS = [
  { title: "Catch me up", prompt: "Summarise my most recent meeting in a few lines." },
  { title: "My action items", prompt: "What action items are assigned to me across recent meetings?" },
  { title: "Decisions", prompt: "What decisions did we make this week?" },
  { title: "Still open", prompt: "Which questions are still unresolved?" },
];

export function Ask() {
  const [params, setParams] = useSearchParams();
  const meetingId = params.get("meeting");
  const meetingTitle = params.get("title");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const asked = useRef(false);

  const ask = async (question: string) => {
    const q = question.trim();
    if (!q || pending) return;
    const id = ++seq.current;
    setTurns((t) => [...t, { id, question: q }]);
    setInput("");
    setPending(true);
    try {
      const answer = await api.ask(q, meetingId ? { meeting_id: meetingId } : {});
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x)));
    } catch (e) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: e instanceof Error ? e.message : "No answer" } : x)));
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    const q = params.get("q");
    if (q && !asked.current) {
      asked.current = true;
      void ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, pending]);

  return (
    <div className="page ask">
      {meetingId && (
        <div className="scope">
          Asking about <strong>{meetingTitle || "this meeting"}</strong>
          <button className="link" onClick={() => setParams({})}>Ask across all meetings</button>
        </div>
      )}

      {turns.length === 0 ? (
        <section className="ask__empty">
          <Orb size={150} state={pending ? "thinking" : "idle"} />
          <h1 className="display display--md">What do you want to know?</h1>
          <p className="muted">Answers come from your notes and transcripts, with the moment each one was said.</p>
          <div className="starters">
            {STARTERS.map((s) => (
              <button key={s.title} className="starter" onClick={() => ask(s.prompt)}>
                <IconSpark width={18} height={18} />
                <span className="starter__title">{s.title}</span>
                <span className="starter__prompt">{s.prompt}</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <ol className="thread" aria-live="polite">
          {turns.map((t) => (
            <li key={t.id} className="turn">
              <p className="bubble bubble--you">{t.question}</p>
              {t.answer ? (
                <div className="answer">
                  <Orb size={28} />
                  <div className="answer__body">
                    <p className="answer__text">{t.answer.answer}</p>
                    {t.answer.citations.length > 0 && (
                      <ul className="cites">
                        {t.answer.citations.map((c, i) => (
                          <li key={i}>
                            <Link to={`/m/${c.meeting_id}${c.start_ms != null ? `?t=${c.start_ms}` : ""}`}>
                              <span className="cites__where">{c.meeting_title}{c.start_ms != null && <span className="t"> {clock(c.start_ms)}</span>}</span>
                              <span className="cites__quote">“{c.text}”</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="answer__tools">
                      <ListenButton id={`answer-${t.id}`} text={t.answer.answer} />
                      {t.answer.followups.map((f) => (
                        <button key={f} className="chip" onClick={() => ask(f)}>{f}</button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : t.error ? (
                <p className="banner banner--error" role="alert">{t.error}</p>
              ) : (
                <div className="answer answer--pending"><Orb size={28} state="thinking" /><span className="dots" aria-label="Thinking"><i /><i /><i /></span></div>
              )}
            </li>
          ))}
          <div ref={endRef} />
        </ol>
      )}

      <form className="composer" onSubmit={(e) => { e.preventDefault(); void ask(input); }}>
        <DictateButton onText={(text) => { setNotice(null); setInput((v) => (v ? `${v} ${text}` : text)); }} onError={setNotice} />
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Message TeamVoice…" aria-label="Your question" />
        <button className="send" disabled={!input.trim() || pending} aria-label="Send"><IconSend /></button>
      </form>
      {notice && <p className="composer__notice" role="status">{notice}</p>}
    </div>
  );
}
