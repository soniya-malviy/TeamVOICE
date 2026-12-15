# TeamVoice web

Responsive web app for the TeamVoice API, using the same dark theme as the mobile app. Built with React 19, Vite and TypeScript.

## Run

```bash
cd web
cp .env.example .env.local      # point VITE_API_URL at the API; add Supabase keys for Google sign-in
npm install
npm run dev                     # http://localhost:5173
```

The API must allow this origin: `CORS_ORIGINS=["http://localhost:5173"]` in the API's `.env`.

Without Supabase keys, the sign-in screen offers **Continue in local dev mode**. It sends the bearer token `dev`,
which the API accepts only when `DEV_AUTH=true` (never in production).

## What's where

| Screen | File | Notes |
| --- | --- | --- |
| Sign in | `src/pages/SignIn.tsx` | Google via Supabase, or dev token |
| Home | `src/pages/Home.tsx` | Greeting, ask bar, quick actions, recent meetings |
| Record | `src/pages/Record.tsx` | Mic level orb, timestamped notepad, pause/stop. Audio is cut into 60 s self-contained files and uploaded as it records (`src/lib/recorder.ts`). |
| Meeting | `src/pages/Meeting.tsx` | Processing progress, summary with **Listen**, action items, decisions, transcript with renameable speakers, playback that jumps to cited moments |
| Ask | `src/pages/Ask.tsx` | Chat over your meetings with citations. The mic button dictates the question via Sarvam; **Listen** reads answers aloud. |
| Meetings | `src/pages/Library.tsx` | Folders and full-text search |
| Settings | `src/pages/Settings.tsx` | Dictation language, read-aloud language, voice and speed (saved in the browser), export, delete |

Voice buttons hide themselves when the API reports no speech provider (`GET /speech/config`).

`npm run build` type-checks and writes `dist/`, which any static host can serve. Route all paths to `index.html`.
