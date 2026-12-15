// Meeting recorder. Audio is cut into self-contained segments (a fresh MediaRecorder every SEGMENT_MS), so each
// uploaded chunk is a complete file the server's ffmpeg can join. Timeslice fragments would lack headers.

import { pickMime } from "./voice";

const SEGMENT_MS = 60_000;

export interface RecorderEvents {
  onSegment: (blob: Blob, seq: number) => void;
}

export class SegmentRecorder {
  stream: MediaStream | null = null;
  private rec: MediaRecorder | null = null;
  private seq = 0;
  private timer = 0;
  private mime = "";
  private startedAt = 0;
  private accumulated = 0;
  paused = false;
  private finalStop: (() => void) | null = null;

  constructor(private events: RecorderEvents) {}

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.mime = pickMime();
    this.startedAt = performance.now();
    this.next();
  }

  /** Milliseconds of audio recorded so far (pauses excluded). */
  elapsed(): number {
    return this.accumulated + (this.paused || !this.startedAt ? 0 : performance.now() - this.startedAt);
  }

  pause(): void {
    if (!this.rec || this.paused) return;
    this.accumulated += performance.now() - this.startedAt;
    this.paused = true;
    this.rec.pause();
  }

  resume(): void {
    if (!this.rec || !this.paused) return;
    this.startedAt = performance.now();
    this.paused = false;
    this.rec.resume();
  }

  /** Stops for good; resolves once the last segment has been handed to onSegment. */
  stop(): Promise<void> {
    window.clearTimeout(this.timer);
    return new Promise((resolve) => {
      if (!this.rec || this.rec.state === "inactive") {
        this.release();
        return resolve();
      }
      this.finalStop = () => {
        this.release();
        resolve();
      };
      this.accumulated = this.elapsed();
      this.paused = true;
      this.rec.stop();
    });
  }

  private next(): void {
    if (!this.stream) return;
    const rec = new MediaRecorder(this.stream, this.mime ? { mimeType: this.mime } : undefined);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      if (parts.length) this.events.onSegment(new Blob(parts, { type: (rec.mimeType || this.mime).split(";")[0] }), this.seq++);
      if (this.finalStop) {
        const done = this.finalStop;
        this.finalStop = null;
        done();
      } else {
        this.next();
      }
    };
    rec.start();
    this.rec = rec;
    this.schedule();
  }

  private schedule(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.paused) return this.schedule(); // rotate only while audio is flowing
      this.rec?.stop(); // onstop starts the next segment
    }, SEGMENT_MS);
  }

  private release(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
