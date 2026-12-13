/** Format a unix ms timestamp as HH:MM:SS (24h). */
export function formatTimeHMS(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

/** Synthesize a clean, subtle audio chime via Web Audio API. */
export function playNotificationSound(kind: "complete" | "error" | "info"): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes: Array<{ freq: number; start: number; dur: number; gain: number }> =
      kind === "complete"
        ? [
            { freq: 659.25, start: 0, dur: 0.09, gain: 0.08 },
            { freq: 880.0, start: 0.09, dur: 0.16, gain: 0.09 },
          ]
        : kind === "error"
          ? [
              { freq: 330.0, start: 0, dur: 0.11, gain: 0.09 },
              { freq: 246.94, start: 0.11, dur: 0.18, gain: 0.09 },
            ]
          : [{ freq: 587.33, start: 0, dur: 0.09, gain: 0.06 }];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Audio playback may be blocked before user gesture
  }
}

/** Dispatch a native OS notification via the Web Notification API. */
export function sendOsNotification(title: string, body: string): void {
  if (typeof Notification === "undefined") return;

  const fire = () => {
    try {
      new Notification(title, { body, silent: true });
    } catch {
      // Ignore if OS notification fails in sandboxed webview
    }
  };

  if (Notification.permission === "granted") {
    fire();
  } else if (Notification.permission === "default") {
    Notification.requestPermission()
      .then((perm) => {
        if (perm === "granted") fire();
      })
      .catch(() => {});
  }
}
