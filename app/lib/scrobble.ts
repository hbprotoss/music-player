/* ==========================================================================
   拾音 SHIYIN · 播放上报（Subsonic scrobble）
   开始播放发 submission=false；达到 min(50%, 240s) 发一次 submission=true
   ========================================================================== */
import type { ScrobbleSubmission } from "../api/types";

export type ScrobbleSender = (submissions: ScrobbleSubmission[]) => Promise<void>;

export function shouldScrobble(position: number, duration: number): boolean {
  return duration > 0 && position >= Math.min(duration * 0.5, 240);
}

interface ScrobbleSession {
  trackId: string;
  startedAt: number;
  duration: number;
  submitted: boolean;
}

export interface ScrobbleTracker {
  start(trackId: string, duration: number): void;
  update(position: number): void;
  finish(): void;
}

export function createScrobbleTracker(options: {
  send: ScrobbleSender;
  now?: () => number;
}): ScrobbleTracker {
  const { send, now = Date.now } = options;
  let session: ScrobbleSession | null = null;

  function dispatch(submissions: ScrobbleSubmission[]): void {
    try {
      void Promise.resolve(send(submissions)).catch(() => {});
    } catch {
      /* 发送失败吞掉，不打断播放 */
    }
  }

  return {
    start(trackId, duration) {
      if (!trackId) return;
      if (session && session.trackId === trackId) return;
      const startedAt = now();
      session = { trackId, startedAt, duration, submitted: false };
      dispatch([{ id: trackId, time: startedAt, submission: false }]);
    },
    update(position) {
      if (!session || session.submitted) return;
      if (!shouldScrobble(position, session.duration)) return;
      session.submitted = true;
      dispatch([{ id: session.trackId, time: session.startedAt, submission: true }]);
    },
    finish() {
      session = null;
    },
  };
}
