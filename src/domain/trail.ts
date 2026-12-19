// ============================================================
// What a route is like, from its line and heights alone: loop, out and
// back or one way; how hard; its steepest stretch and highest point. The
// difficulty follows a published rule, shown to the person with its
// working, rather than a black box.
// ============================================================

import { cumulativeDistances, distance, localProjection, pointAlong, projectOnLine } from './geo';
import type { Coord } from './model';
import type { WayKind, WayLine } from './router';

export type RouteType = 'loop' | 'out-and-back' | 'one-way';

/** Ends this close together make a loop. */
const LOOP_ENDS_M = 40;
/** A way back this close to the way out counts as retracing it. */
const RETRACE_M = 25;

/**
 * A loop ends where it began. An out-and-back also ends near its start,
 * but most of its second half retraces the first.
 */
export function routeType(coords: readonly Coord[]): RouteType {
  if (coords.length < 2) return 'one-way';
  const a = coords[0]!;
  const b = coords[coords.length - 1]!;
  const cum = cumulativeDistances(coords);
  const length = cum[cum.length - 1]!;
  const ends = distance(a[1], a[0], b[1], b[0]);
  if (ends > Math.max(LOOP_ENDS_M, length * 0.02)) return 'one-way';
  // Split at the farthest point from the start (the turnaround, if there is one).
  let turn = 0;
  let far = -1;
  coords.forEach((c, i) => {
    const d = distance(a[1], a[0], c[1], c[0]);
    if (d > far) {
      far = d;
      turn = i;
    }
  });
  const out = coords.slice(0, turn + 1);
  const outCum = cumulativeDistances(out);
  let near = 0;
  let samples = 0;
  for (let m = cum[turn]!; m <= length; m += 20) {
    const p = pointAlong(coords, cum, m)!.point;
    const proj = projectOnLine(p[1], p[0], out, outCum);
    samples++;
    if (proj && proj.distance <= RETRACE_M) near++;
  }
  return samples && near / samples >= 0.7 ? 'out-and-back' : 'loop';
}

export const ROUTE_TYPE_WORDS: Record<RouteType, string> = {
  loop: 'Loop',
  'out-and-back': 'Out and back',
  'one-way': 'One way',
};

export type Difficulty = 'easy' | 'moderate' | 'hard';

export const DIFFICULTY_WORDS: Record<Difficulty, string> = { easy: 'Easy', moderate: 'Moderate', hard: 'Hard' };

/**
 * The US National Park Service's rule from Shenandoah National Park:
 * √(2 × climb in feet × distance in miles). Under 50 is its "easiest";
 * 50 to 150 its "moderate" and "moderately strenuous"; above that its
 * "strenuous" grades.
 */
export function difficulty(distanceM: number, climbM: number): { level: Difficulty; score: number } {
  const score = Math.round(Math.sqrt(2 * Math.max(0, climbM) * 3.28084 * (Math.max(0, distanceM) / 1609.344)));
  return { level: score < 50 ? 'easy' : score <= 150 ? 'moderate' : 'hard', score };
}

/**
 * The steepest climb over a stretch of `windowM` metres, from a profile of
 * [metres along, height]. Null when the profile is too short to tell.
 */
export function steepest(profile: readonly [number, number][], windowM = 100): { grade: number; from: number; to: number } | null {
  if (profile.length < 2 || profile[profile.length - 1]![0] - profile[0]![0] < windowM) return null;
  let best: { grade: number; from: number; to: number } | null = null;
  let j = 0;
  for (let i = 0; i < profile.length; i++) {
    const [d0, e0] = profile[i]!;
    while (j < profile.length - 1 && profile[j]![0] - d0 < windowM) j++;
    const [d1, e1] = profile[j]!;
    if (d1 - d0 < windowM * 0.8) break;
    const grade = (e1 - e0) / (d1 - d0);
    if (!best || grade > best.grade) best = { grade, from: d0, to: d1 };
  }
  return best;
}

/** The highest point of a profile, and where along it. */
export function highest(profile: readonly [number, number][]): { height: number; at: number } | null {
  if (!profile.length) return null;
  let best = profile[0]!;
  for (const p of profile) if (p[1] > best[1]) best = p;
  return { height: best[1], at: best[0] };
}

// ---- The ground underfoot ----

export type Ground = WayKind | 'off-network';
export const GROUNDS: readonly Ground[] = ['path', 'track', 'quiet-road', 'road', 'off-network'];
export const GROUND_WORDS: Record<Ground, string> = {
  path: 'Path',
  track: 'Track',
  'quiet-road': 'Quiet road',
  road: 'Road',
  'off-network': 'Off the mapped paths',
};

export interface WayMix {
  /** Metres of each kind of ground. */
  metres: Record<Ground, number>;
  /** Metres known to be paved, and known not to be. */
  paved: number;
  unpaved: number;
}

/** A route point this close to a way is on it. */
const ON_WAY_M = 15;
const MIX_STEP_M = 20;
/** Where two ways run side by side, the one a walker would choose. */
const PREFERENCE: Record<WayKind, number> = { path: 0, track: 1, 'quiet-road': 2, road: 3 };

/**
 * What a route goes along: a point every 20 m is matched to the nearest
 * way within 15 m (a path before a road where both are that close).
 */
export function wayMix(coords: readonly Coord[], ways: readonly WayLine[]): WayMix {
  const metres: Record<Ground, number> = { path: 0, track: 0, 'quiet-road': 0, road: 0, 'off-network': 0 };
  const mix: WayMix = { metres, paved: 0, unpaved: 0 };
  if (coords.length < 2) return mix;
  const first = coords[0]!;
  const proj = localProjection(first[1], first[0]);
  // Segments in a grid of 50 m cells.
  const CELL = 50;
  const grid = new Map<string, { a: [number, number]; b: [number, number]; way: WayLine }[]>();
  for (const way of ways) {
    for (let i = 0; i < way.coords.length - 1; i++) {
      const a = proj.toXY(way.coords[i]![1], way.coords[i]![0]);
      const b = proj.toXY(way.coords[i + 1]![1], way.coords[i + 1]![0]);
      const x0 = Math.floor((Math.min(a[0], b[0]) - ON_WAY_M) / CELL);
      const x1 = Math.floor((Math.max(a[0], b[0]) + ON_WAY_M) / CELL);
      const y0 = Math.floor((Math.min(a[1], b[1]) - ON_WAY_M) / CELL);
      const y1 = Math.floor((Math.max(a[1], b[1]) + ON_WAY_M) / CELL);
      if ((x1 - x0) * (y1 - y0) > 400) continue;
      for (let x = x0; x <= x1; x++)
        for (let y = y0; y <= y1; y++) {
          const k = `${x},${y}`;
          let cell = grid.get(k);
          if (!cell) grid.set(k, (cell = []));
          cell.push({ a, b, way });
        }
    }
  }
  const cum = cumulativeDistances(coords);
  const length = cum[cum.length - 1]!;
  for (let m = MIX_STEP_M / 2; m < length; m += MIX_STEP_M) {
    const step = Math.min(MIX_STEP_M, length - (m - MIX_STEP_M / 2));
    const p = pointAlong(coords, cum, m)!.point;
    const [px, py] = proj.toXY(p[1], p[0]);
    const cell = grid.get(`${Math.floor(px / CELL)},${Math.floor(py / CELL)}`) ?? [];
    let best: WayLine | null = null;
    let bestScore = Infinity;
    for (const s of cell) {
      const dx = s.b[0] - s.a[0];
      const dy = s.b[1] - s.a[1];
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((px - s.a[0]) * dx + (py - s.a[1]) * dy) / len2)) : 0;
      const d = Math.hypot(s.a[0] + t * dx - px, s.a[1] + t * dy - py);
      if (d > ON_WAY_M) continue;
      // Nearest wins, but a path within 5 m of a road beats it.
      const score = d + PREFERENCE[s.way.kind ?? 'road'] * 5;
      if (score < bestScore) {
        bestScore = score;
        best = s.way;
      }
    }
    if (!best) {
      metres['off-network'] += step;
      continue;
    }
    metres[best.kind ?? 'road'] += step;
    if (best.paved === true) mix.paved += step;
    else if (best.paved === false) mix.unpaved += step;
  }
  return mix;
}
