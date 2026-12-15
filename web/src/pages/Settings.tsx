import { useEffect, useState } from "react";
import { ListenButton } from "../components/Voice";
import { API_URL, api, type Me } from "../lib/api";
import { signOut, useSession } from "../lib/auth";
import { LANGUAGE_NAMES, loadVoicePrefs, saveVoicePrefs, useSpeechConfig, type VoicePrefs } from "../lib/voice";

const SAMPLE: Record<string, string> = {
  "en-IN": "Here's your summary. Priya will send the pricing deck by Friday.",
  "hi-IN": "यह रही आपकी मीटिंग की झलक। प्रिया शुक्रवार तक प्राइसिंग डेक भेज देंगी।",
  "ta-IN": "உங்கள் கூட்டத்தின் சுருக்கம் இதோ.",
  "te-IN": "మీ సమావేశ సారాంశం ఇదిగో.",
  "bn-IN": "আপনার মিটিংয়ের সারাংশ এখানে।",
};

export function Settings() {
  const session = useSession();
  const speech = useSpeechConfig();
  const [me, setMe] = useState<Me | null>(null);
  const [prefs, setPrefs] = useState<VoicePrefs>(loadVoicePrefs);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => void api.me().then(setMe, () => undefined), []);
  const update = (patch: Partial<VoicePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveVoicePrefs(next);
  };

  const exportData = async () => {
    const blob = await api.exportData();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `teamvoice-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const deleteAccount = async () => {
    if (window.prompt('This deletes every meeting, note and recording. Type "delete" to confirm.') !== "delete") return;
    await api.deleteAccount();
    await signOut();
  };

  const languages = speech?.languages.length ? speech.languages : ["en-IN", "hi-IN"];

  return (
    <div className="page page--narrow settings">
      <h1 className="display display--sm">Settings</h1>

      <section className="group">
        <h2>Account</h2>
        <dl className="facts">
          <div><dt>Signed in as</dt><dd>{session?.dev ? "Local dev user" : me?.email ?? "…"}</dd></div>
          <div><dt>Meetings</dt><dd>{me?.meeting_count ?? "…"}</dd></div>
          <div><dt>Recordings kept for</dt><dd>{me ? (me.audio_retention_days ? `${me.audio_retention_days} days` : "Deleted after transcription") : "…"}</dd></div>
          <div><dt>API</dt><dd className="mono-ish">{API_URL}</dd></div>
        </dl>
      </section>

      <section className="group">
        <h2>Voice</h2>
        {!speech ? (
          <p className="muted">Checking the server…</p>
        ) : !speech.read_aloud && !speech.dictation ? (
          <p className="banner">
            Voice features are off on this server. Add <code>SARVAM_API_KEY</code> to the API's <code>.env</code> and
            restart it to turn on speaking your questions and listening to summaries.
          </p>
        ) : (
          <>
            <p className="muted small">Powered by Sarvam AI. These choices are saved in this browser.</p>
            {speech.dictation && (
              <label className="field">
                <span>Language you speak in</span>
                <select value={prefs.dictationLanguage} onChange={(e) => update({ dictationLanguage: e.target.value })}>
                  {["auto", ...Object.keys(LANGUAGE_NAMES).filter((k) => k !== "auto")].map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l]}</option>)}
                </select>
              </label>
            )}
            {speech.read_aloud && (
              <>
                <div className="field-row">
                  <label className="field">
                    <span>Read-aloud language</span>
                    <select value={prefs.language} onChange={(e) => update({ language: e.target.value })}>
                      {languages.map((l) => <option key={l} value={l}>{LANGUAGE_NAMES[l] ?? l}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Voice</span>
                    <select value={prefs.speaker || speech.voices[0]} onChange={(e) => update({ speaker: e.target.value })}>
                      {speech.voices.map((v) => <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1).replace(/_/g, " ")}</option>)}
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>Speed <span className="muted">{prefs.pace.toFixed(1)}×</span></span>
                  <input type="range" min={0.5} max={2} step={0.1} value={prefs.pace} onChange={(e) => update({ pace: Number(e.target.value) })} />
                </label>
                <ListenButton id="voice-sample" text={SAMPLE[prefs.language] ?? SAMPLE["en-IN"]} label="Play a sample" />
              </>
            )}
          </>
        )}
      </section>

      <section className="group">
        <h2>Your data</h2>
        <div className="stack">
          <button className="btn btn--ghost" onClick={() => exportData().then(() => setStatus("Export downloaded."), (e) => setStatus(e.message))}>
            Download everything (JSON)
          </button>
          <button className="btn btn--ghost" onClick={() => signOut()}>Sign out</button>
          <button className="btn btn--danger" onClick={deleteAccount}>Delete account and all meetings</button>
        </div>
        {status && <p className="muted small" role="status">{status}</p>}
      </section>
    </div>
  );
}
