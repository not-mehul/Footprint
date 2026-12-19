// ============================================================
// How long the battery lasts at this rate: readings taken while
// recording, a straight line fitted through the last half hour of them,
// and the time until it reaches empty. Nothing is said until it has
// fallen at least 2% over 10 minutes, or while it charges.
// ============================================================

export interface Reading {
  t: number;
  /** 0–1. */
  level: number;
  charging: boolean;
}

const WINDOW_MS = 30 * 60_000;
const MIN_SPAN_MS = 10 * 60_000;
const MIN_DROP = 0.02;

/** Milliseconds left at the recent rate, or null when it can't yet be told. */
export function batteryLeftMs(readings: readonly Reading[]): number | null {
  const last = readings[readings.length - 1];
  if (!last || last.charging) return null;
  // Only since it last stopped charging, and within the window.
  let from = readings.length - 1;
  while (from > 0 && !readings[from - 1]!.charging && last.t - readings[from - 1]!.t <= WINDOW_MS) from--;
  const use = readings.slice(from);
  if (use.length < 2) return null;
  const first = use[0]!;
  if (last.t - first.t < MIN_SPAN_MS || first.level - last.level < MIN_DROP) return null;
  // Least squares: level against time.
  const n = use.length;
  const mt = use.reduce((a, r) => a + r.t, 0) / n;
  const ml = use.reduce((a, r) => a + r.level, 0) / n;
  let num = 0;
  let den = 0;
  for (const r of use) {
    num += (r.t - mt) * (r.level - ml);
    den += (r.t - mt) ** 2;
  }
  const slope = den > 0 ? num / den : 0;
  if (slope >= 0) return null;
  return Math.max(0, last.level / -slope);
}

/** "about 6 h", "about 40 min": rounded the way a person would say it. */
export function batteryWords(ms: number): string {
  const min = ms / 60_000;
  if (min < 60) return `about ${Math.max(5, Math.round(min / 5) * 5)} min`;
  const h = min / 60;
  if (h < 10) return `about ${Math.round(h * 2) / 2} h`.replace('.5 h', '½ h');
  return h > 48 ? 'over 2 days' : `about ${Math.round(h)} h`;
}
