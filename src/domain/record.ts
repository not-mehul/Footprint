// ============================================================
// Your record: totals for a year or all time, the months they fell in,
// records (longest, most climb, fastest 5 km and 10 km), whether an
// activity went along a route, and cutting an activity's points to trim,
// split or join it. Pure: the screens and src/state do the storing.
// ============================================================

import { cumulativeDistances, distance, projectOnLine } from './geo';
import type { ActivityType, Coord, Session, TrackPoint } from './model';
import { MAX_ACCURACY_M } from './stats';

/** The distances a run's best efforts are kept for, in metres. */
export const BEST_DISTANCES = [5000, 10000] as const;
export type BestDistance = (typeof BEST_DISTANCES)[number];
export type Bests = Partial<Record<`${BestDistance}`, number>>;

/**
 * The quickest time over `meters` anywhere in the activity: a sliding window over its fixes, the time scaled to
 * exactly that distance. Pauses don't count: distance and time only add up within a segment.
 */
export function bestEffort(points: readonly TrackPoint[], meters: number): number | null {
  const good = points.filter((p) => p.accuracyMeters <= MAX_ACCURACY_M);
  if (good.length < 2) return null;
  // Distance and active time from the start, both standing still across a pause.
  const d: number[] = [0];
  const t: number[] = [0];
  for (let i = 1; i < good.length; i++) {
    const a = good[i - 1]!;
    const b = good[i]!;
    const same = a.segment === b.segment;
    d.push(d[i - 1]! + (same ? distance(a.latitude, a.longitude, b.latitude, b.longitude) : 0));
    t.push(t[i - 1]! + (same ? Math.max(0, b.timestamp - a.timestamp) : 0));
  }
  if (d[d.length - 1]! < meters) return null;
  let best = Infinity;
  let i = 0;
  for (let j = 1; j < good.length; j++) {
    while (i + 1 < j && d[j]! - d[i + 1]! >= meters) i++;
    const span = d[j]! - d[i]!;
    if (span >= meters && t[j]! > t[i]!) best = Math.min(best, ((t[j]! - t[i]!) * meters) / span);
  }
  return Number.isFinite(best) ? Math.round(best) : null;
}

export function bestsOf(points: readonly TrackPoint[]): Bests {
  const out: Bests = {};
  for (const m of BEST_DISTANCES) {
    const ms = bestEffort(points, m);
    if (ms !== null) out[`${m}`] = ms;
  }
  return out;
}

export type TypeFilter = ActivityType | 'all';

export interface Totals {
  count: number;
  distance: number;
  movingMs: number;
  climb: number;
}

export const inYear = (s: { startTime: number }, year: number) => new Date(s.startTime).getFullYear() === year;

export function totals(sessions: readonly Session[], type: TypeFilter = 'all', year: number | null = null): Totals {
  const out: Totals = { count: 0, distance: 0, movingMs: 0, climb: 0 };
  for (const s of sessions) {
    if (type !== 'all' && s.type !== type) continue;
    if (year !== null && !inYear(s, year)) continue;
    out.count++;
    out.distance += s.totalDistanceMeters;
    out.movingMs += s.movingTimeMs;
    out.climb += s.elevationGainMeters;
  }
  return out;
}

/** Distance by month of one year, January first. */
export function byMonth(sessions: readonly Session[], year: number, type: TypeFilter = 'all'): number[] {
  const out = Array.from({ length: 12 }, () => 0);
  for (const s of sessions) {
    if ((type !== 'all' && s.type !== type) || !inYear(s, year)) continue;
    out[new Date(s.startTime).getMonth()]! += s.totalDistanceMeters;
  }
  return out;
}

/** Distance by year, oldest first, every year from the first to `upTo` included. */
export function byYear(sessions: readonly Session[], type: TypeFilter = 'all', upTo = new Date().getFullYear()): { year: number; meters: number }[] {
  const kept = sessions.filter((s) => type === 'all' || s.type === type);
  if (!kept.length) return [];
  const first = Math.min(...kept.map((s) => new Date(s.startTime).getFullYear()));
  const out = Array.from({ length: Math.max(1, upTo - first + 1) }, (_, i) => ({ year: first + i, meters: 0 }));
  for (const s of kept) {
    const row = out[new Date(s.startTime).getFullYear() - first];
    if (row) row.meters += s.totalDistanceMeters;
  }
  return out;
}

export interface Records {
  longest: Session | null;
  mostClimb: Session | null;
  fastest: Partial<Record<`${BestDistance}`, { session: Session; ms: number }>>;
}

/** Records among the activities given: fastest efforts are for runs only. */
export function records(sessions: readonly (Session & { bests?: Bests })[], type: TypeFilter = 'all', year: number | null = null): Records {
  const kept = sessions.filter((s) => (type === 'all' || s.type === type) && (year === null || inYear(s, year)));
  const most = (key: (s: Session) => number) => kept.reduce<Session | null>((best, s) => (key(s) > 0 && (!best || key(s) > key(best)) ? s : best), null);
  const fastest: Records['fastest'] = {};
  for (const m of BEST_DISTANCES) {
    for (const s of kept) {
      const ms = s.type === 'run' ? s.bests?.[`${m}`] : undefined;
      if (ms !== undefined && (!fastest[`${m}`] || ms < fastest[`${m}`]!.ms)) fastest[`${m}`] = { session: s, ms };
    }
  }
  return { longest: most((s) => s.totalDistanceMeters), mostClimb: most((s) => s.elevationGainMeters), fastest };
}

/**
 * Whether an activity's line went along a route: it starts near the route, its length is close, and nearly all of
 * it lies within 60 m of the route. Uses the activity's thumbnail line, which is enough to tell.
 */
export function followedRoute(shape: readonly [number, number][], sessionMeters: number, route: readonly Coord[], routeMeters: number): boolean {
  if (shape.length < 3 || route.length < 2 || routeMeters < 200) return false;
  if (Math.abs(sessionMeters - routeMeters) > routeMeters * 0.2) return false;
  const first = shape[0]!;
  const ends = [route[0]!, route[route.length - 1]!];
  // Either way round: within 300 m of one of its ends.
  if (!ends.some((e) => distance(first[1], first[0], e[1], e[0]) < 300)) return false;
  const cum = cumulativeDistances(route);
  let near = 0;
  for (const p of shape) {
    const hit = projectOnLine(p[1], p[0], route, cum);
    if (hit && hit.distance <= 60) near++;
  }
  return near / shape.length >= 0.85;
}

// ---------- cutting an activity ----------

/** The points from index `from` to `to`, both kept. */
export function trimPoints(points: readonly TrackPoint[], from: number, to: number): TrackPoint[] {
  return points.slice(Math.max(0, from), Math.min(points.length, to + 1));
}

/** Two activities' points from one: the first up to `at`, the second from it, each under its own id. */
export function splitPoints(points: readonly TrackPoint[], at: number, firstId: string, secondId: string): [TrackPoint[], TrackPoint[]] {
  return [points.slice(0, at + 1).map((p) => ({ ...p, sessionId: firstId })), points.slice(at).map((p) => ({ ...p, sessionId: secondId }))];
}

/** One activity's points from two, in time order, the later one's segments after the earlier's so no line joins them (unless it carries straight on). */
export function joinPoints(a: readonly TrackPoint[], b: readonly TrackPoint[], id: string): TrackPoint[] {
  const [first, second] = (a[0]?.timestamp ?? 0) <= (b[0]?.timestamp ?? 0) ? [a, b] : [b, a];
  // One split from the other carries on without a break: the second begins on the first's last fix.
  const carriesOn = !!first.length && !!second.length && first[first.length - 1]!.timestamp === second[0]!.timestamp;
  const offset = Math.max(-1, ...first.map((p) => p.segment)) + (carriesOn ? 0 : 1) - Math.min(Infinity, ...second.map((p) => p.segment));
  const out = [...first.map((p) => ({ ...p, sessionId: id })), ...second.map((p) => ({ ...p, sessionId: id, segment: p.segment + (Number.isFinite(offset) ? offset : 0) }))];
  out.sort((x, y) => x.timestamp - y.timestamp);
  return out.filter((p, i) => i === 0 || p.timestamp > out[i - 1]!.timestamp);
}
