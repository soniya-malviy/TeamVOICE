# TeamVoice

TeamVoice is a notepad-first AI meeting companion. The app records audio and timestamped notes. This
service transcribes the recording, names the speakers, and returns enhanced notes. Your own lines are kept
verbatim, and each AI addition links back to the transcript.

## Product tour
https://drive.google.com/file/d/1NBIQnLnF-O_RLh4wLjerrIIFcqbgfK61/view?usp=sharing
Who promised to send the launch invites, and when? In this 2-minute narrated walkthrough, follow a team from an in-person meeting to a completed task. See how to record with consent, take timestamped notes, review the summary, and check a request against the speaker’s exact words.

The demo also shows how to filter tasks by meeting or date, correct an assignee or deadline, mark work complete, and use Ask to find the original conversation. It uses fictional meeting data and simulated responses.

<!-- Replace the example URL with your Google Drive sharing link and remove the comment markers around the link below. -->
<!-- [Watch the narrated TeamVoice tour on Google Drive (2 min 15 sec)](https://drive.google.com/file/d/YOUR_FILE_ID/view?usp=sharing) -->

## Architecture

Ports and adapters, with dependencies pointing inward:

```
app/domain     entities + domain errors           (no framework, no vendors)
app/ports      Protocols: repositories/UoW, auth, storage, STT, LLM, audio
app/services   use cases; depend only on ports
app/jobs       Postgres-backed queue runner: transcribe → speakers → enhance
app/adapters   SQLAlchemy, Supabase (auth JWKS, storage), Deepgram, Groq, Sarvam, Anthropic, ffmpeg
app/api        FastAPI routes (thin), DTOs, error mapping
app/container  composition root: the only place that picks concrete adapters
```

Patterns in use:

- **Repository and Unit of Work** for persistence.
- **Strategy and Factory** for providers, chosen from settings.
- **Command registry** for job handlers.
- **Dependency injection** through FastAPI dependencies and the container.

Tests swap in the in-memory fakes from `tests/fakes.py`.

For a fuller, browser-rendered architecture guide with diagrams, see [`app/architecture.html`](app/architecture.html).

## High-level design

```mermaid
flowchart TB
    Client[Mobile / web client]

    subgraph API[TeamVoice API]
        Auth[Authentication middleware]
        Routes[FastAPI routes]
        Services[Application services]
        Queue[Postgres-backed job queue]
        Worker[Job worker]
    end

    subgraph Core[Domain and ports]
        Domain[Domain models and rules]
        Ports[Repository, storage, STT, LLM, and audio ports]
    end

    subgraph Infrastructure[Adapters]
        DB[(Postgres)]
        Storage[Object storage]
        Audio[FFmpeg audio assembler]
        STT[Deepgram, Groq or Sarvam STT]
        Voice[Sarvam dictation + read-aloud]
        LLM[Anthropic or OpenAI-compatible LLM]
    end

    Client -->|HTTPS| Auth --> Routes --> Services
    Services --> Domain
    Services --> Ports
    Services --> Queue
    Queue --> Worker
    Worker --> Services
    Ports --> DB
    Ports --> Storage
    Ports --> Audio
    Ports --> STT
    Ports --> LLM
    Ports --> Voice
```

## Recording and processing sequence

Audio chunks are uploaded during recording, but they are not transcribed individually. Processing begins only after
the client calls `POST /meetings/{meeting_id}/finish`; the worker then assembles every uploaded chunk and executes
the transcription, speaker, and enhancement stages in order.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as TeamVoice API
    participant S as Object storage
    participant D as Postgres
    participant W as Job worker
    participant F as FFmpeg
    participant T as Speech-to-text provider
    participant L as LLM provider

    loop While recording, for each audio chunk
        C->>A: POST /meetings/{id}/chunks
        A->>D: Create pending chunk record
        A-->>C: Signed upload URL
        C->>S: Upload chunk directly
        C->>A: POST /chunks/{chunkId}/uploaded
        A->>D: Mark chunk uploaded
    end

    Note over C,W: No transcription or analysis is queued during recording.
    C->>A: POST /meetings/{id}/finish
    A->>D: Set meeting to processing; enqueue transcribe job
    A-->>C: 202 Accepted

    W->>D: Claim transcribe job and list uploaded chunks
    W->>S: Download all uploaded chunks
    W->>F: Concatenate and normalize audio
    W->>T: Transcribe assembled recording with diarization
    T-->>W: Transcript segments and detected languages
    W->>D: Persist transcript; enqueue speaker job
    W->>S: Delete source chunks

    W->>D: Claim speaker job
    W->>L: Suggest speaker names from transcript and attendees
    W->>D: Persist suggestions; enqueue enhance job

    W->>D: Claim enhance job
    W->>L: Generate grounded enhanced notes
    W->>D: Persist enhanced notes; meeting becomes ready
```

## Sarvam AI: speech-to-text and text-to-speech

[Sarvam](https://docs.sarvam.ai) covers the 22 scheduled Indian languages plus English, including mid-sentence
code-mixing (Hinglish and similar). Set `SARVAM_API_KEY` in `.env` and it is used in two places:

| Feature | Setting | Sarvam API | Code |
| --- | --- | --- | --- |
| Meeting transcription with speakers | `STT_PROVIDER=sarvam` | Batch speech-to-text (Saaras v4, diarized, up to 2 h per file) | `app/adapters/stt/sarvam.py` |
| Dictation: speak a question or note | on whenever the key is set | REST speech-to-text (clips under ~30 s) | `app/adapters/speech/sarvam.py` |
| Read-aloud: listen to summaries and answers | on whenever the key is set | Text-to-speech (Bulbul v3, MP3) | `app/adapters/speech/sarvam.py` |

The batch adapter creates a job, uploads the assembled recording to Sarvam's presigned URL, starts it, polls until it
completes, then downloads the output JSON and maps `diarized_transcript.entries` onto transcript segments. Folder
vocabulary and attendee names are sent as `keyterms` (Saaras v4 only, 50 terms max). Long meetings can sit in
Sarvam's queue, so raise `JOB_STALE_AFTER_S` (e.g. `3600`). The adapter stops waiting 2 minutes before that limit.

Voice endpoints, all authenticated and rate-limited (`RATE_LIMIT_SPEECH_PER_HOUR`):

- `GET /speech/config` returns whether dictation and read-aloud are on, plus the voices and languages.
- `POST /speech/transcribe?language=hi-IN` takes the raw audio body (`Content-Type: audio/webm` etc.) and returns `{text, language}`.
- `POST /speech/synthesize` takes `{text, language?, speaker?, pace?}` and returns `audio/mpeg`.

They answer `503` when no speech provider is configured. `SPEECH_PROVIDER=fake` gives deterministic stubs for local work.

## Web app

`web/` is a responsive React web app (Vite + TypeScript) for desktop and mobile browsers. It covers sign-in,
recording with timestamped notes, the meeting view (summary, action items, transcript with speakers, playback),
Ask with voice input and read-aloud, search, and settings. See [`web/README.md`](web/README.md).

## Run locally

Install Python 3.13, uv, Node.js 22.12+ with npm, and make. Use Docker Compose for PostgreSQL or point `DATABASE_URL` at an existing local database. Install ffmpeg for audio processing.

### 1. Configure the API and web app

From the repository root, create any missing environment files. These commands preserve existing settings.

```bash
cp -n .env.example .env
cp -n web/.env.example web/.env.local
```

For local development without provider keys, set the following in `.env` and leave the Supabase values empty in `web/.env.local`. Fake providers return sample results. Enable dev authentication only on a private development machine.

```dotenv
DEV_AUTH=true
STT_PROVIDER=fake
LLM_PROVIDER=fake
SPEECH_PROVIDER=fake
RUN_WORKER_IN_PROCESS=true
CORS_ORIGINS=["http://localhost:5173"]
```

### 2. Start the API

```bash
make db        # Skip if PostgreSQL is already running on port 5432
make migrate
make dev
```

Check [API health](http://localhost:8000/health) for `{"status":"ok"}` or open the [API docs](http://localhost:8000/docs). If you disable the in-process worker, run `make worker` in another terminal.

### 3. Start the web app

In a second terminal, run these commands from the repository root.

```bash
cd web
npm ci
npm run dev
```

Open [TeamVoice](http://localhost:5173), choose **Continue in local dev mode**, and allow microphone access when recording. Keep `VITE_API_URL=http://localhost:8000` in `web/.env.local` for the default API port.

If startup stalls in a cloud-synced folder on macOS, select **Keep Downloaded** in Finder or use a checkout outside the synced folder.

## Development checks

```bash
make check
npm --prefix web run typecheck
npm --prefix web run build
```

Database tests drop and recreate the schema. Set `TEST_DATABASE_URL` to a separate disposable database before running `make test` to include those tests.
