// ============================================================
// A trip plan told to someone before setting out: when you start, when
// you mean to be back, and what to say. The time to be back by is the
// estimate plus a margin (an hour, or a quarter of the estimate if more),
// rounded up to the quarter hour.
// ============================================================

const QUARTER = 15 * 60_000;

export function defaultBackBy(startAt: number, estimateMs: number): number {
  const margin = Math.max(3_600_000, estimateMs * 0.25);
  return Math.ceil((startAt + estimateMs + margin) / QUARTER) * QUARTER;
}

/** A time today as epoch ms, from "HH:MM"; tomorrow if that's more than an hour ago. */
export function timeToday(hhmm: string, now = Date.now()): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < now - 3_600_000) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export const hhmm = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export interface TripWords {
  name: string;
  distance: string;
  climb: string | null;
  duration: string;
  start: string;
  backBy: string;
  /** [lat, lon] of the start. */
  startAt: [number, number] | null;
}

/** The message: what, where it starts, when, and when to worry. */
export function tripMessage(t: TripWords): string {
  const lines = [
    `I’m going on ${t.name}: ${t.distance}${t.climb ? `, ${t.climb} of climb` : ''}, about ${t.duration}.`,
    `Starting ${t.start}, back by ${t.backBy}.`,
    t.startAt ? `It starts here: https://www.openstreetmap.org/?mlat=${t.startAt[0].toFixed(5)}&mlon=${t.startAt[1].toFixed(5)}#map=15/${t.startAt[0].toFixed(5)}/${t.startAt[1].toFixed(5)}` : null,
    'The route and a map are attached. If you haven’t heard from me by then, try to reach me, and if you can’t, call for help.',
  ];
  return lines.filter(Boolean).join('\n');
}
