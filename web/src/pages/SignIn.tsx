import { useState } from "react";
import { Orb } from "../components/Orb";
import { googleAvailable, signInDev, signInWithGoogle } from "../lib/auth";

export function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const google = async () => {
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Google sign-in failed");
    }
  };
  return (
    <div className="signin">
      <div className="signin__stage">
        <Orb size={220} state="speaking" />
        <ul className="signin__languages" aria-label="Languages TeamVoice understands">
          <li lang="hi">नमस्ते</li>
          <li lang="ta">வணக்கம்</li>
          <li>Hello</li>
          <li lang="bn">নমস্কার</li>
          <li lang="te">నమస్కారం</li>
        </ul>
      </div>
      <div className="signin__panel">
        <div className="brand">
          <span className="brand__mark" aria-hidden>T</span>
          <span className="brand__name">TeamVoice</span>
        </div>
        <h1 className="display">Write what matters. TeamVoice hears the rest.</h1>
        <p className="lede">
          Record a meeting, jot a few lines, and get notes back with every speaker named, in Hindi, English, Tamil or
          however your team actually talks.
        </p>
        <div className="signin__actions">
          {googleAvailable && (
            <button className="btn btn--light" onClick={google}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
              </svg>
              Continue with Google
            </button>
          )}
          <button className={`btn ${googleAvailable ? "btn--ghost" : "btn--primary"}`} onClick={() => signInDev()}>
            Continue in local dev mode
          </button>
          <p className="hint">
            Dev mode uses the API's <code>DEV_AUTH</code> token, so it only works against a local server with{" "}
            <code>DEV_AUTH=true</code>.
          </p>
          {error && <p className="inline-error" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
