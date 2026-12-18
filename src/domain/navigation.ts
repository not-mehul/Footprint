// ============================================================
// Following a route without a routing server: where the walker is
// along the line, how far off it, and which bend comes next.
//
// The same rules run in the Android tracking service
// (android/…/nav/Guide.kt), so alerts still fire with the screen off;
// this copy drives the page's banner and the browser build. Change one,
// change both: tests/unit/navigation.test.ts and GuideTest.kt check the
// same cases.
// ============================================================

import { bearing, cumulativeDistances, distance, pointAlong, projectOnLine, resample, turnAngle } from './geo';
import type { Coord } from './model';

/** Default off-route distance (the plan's 40 m). */
export const OFF_ROUTE_DEFAULT_M = 40;
/** A bend sharper than this is a turn worth calling. */
export const TURN_MIN_ANGLE = 45;
/** How far ahead of a turn it is called. */
export const TURN_ALERT_M = 30;
/** Consecutive fixes off the line before it counts: one wild fix never alarms. */
const OFF_ROUTE_FIXES = 2;
/** Back on route once within this share of the threshold (hysteresis). */
const BACK_ON_SHARE = 0.75;
/** How far along the line the next fix is looked for, before searching all of it. */
const SEARCH_AHEAD_M = 400;
const SEARCH_BEHIND_M = 60;
/** Within this of the end, and most of the way along, the route is done. */
const ARRIVE_M = 25;

export type TurnDirection = 'slight-left' | 'left' | 'sharp-left' | 'slight-right' | 'right' | 'sharp-right' | 'u-turn';

export interface Turn {
  /** Metres from the start of the route. */
  along: number;
  /** Signed: negative is left. */
  angle: number;
  direction: TurnDirection;
  point: [number, number];
}

export function turnDirection(angle: number): TurnDirection {
  const a = Math.abs(angle);
  const side = angle < 0 ? 'left' : 'right';
  if (a >= 150) return 'u-turn';
  if (a >= 110) return `sharp-${side}`;
  if (a >= 60) return side;
  return `slight-${side}`;
}

/**
 * The turns along a line: resampled every 10 m, each sample compares the
 * bearing over the 20 m before it with the 20 m after. Neighbouring
 * samples of one bend are merged into its sharpest.
 */
export function findTurns(coords: readonly Coord[], minAngle = TURN_MIN_ANGLE): Turn[] {
  const step = 10;
  const look = 2;
  const pts = resample(coords, step);
  if (pts.length < 2 * look + 1) return [];
  const candidates: Turn[] = [];
  for (let i = look; i < pts.length - look; i++) {
    const a = pts[i - look]!;
    const b = pts[i]!;
    const c = pts[i + look]!;
    if (distance(a[1], a[0], b[1], b[0]) < 5 || distance(b[1], b[0], c[1], c[0]) < 5) continue;
    const angle = turnAngle(bearing(a[1], a[0], b[1], b[0]), bearing(b[1], b[0], c[1], c[0]));
    if (Math.abs(angle) >= minAngle) candidates.push({ along: i * step, angle, direction: turnDirection(angle), point: b });
  }
  const turns: Turn[] = [];
  for (const t of candidates) {
    const prev = turns[turns.length - 1];
    if (prev && t.along - prev.along <= 3 * step && Math.sign(t.angle) === Math.sign(prev.angle)) {
      if (Math.abs(t.angle) > Math.abs(prev.angle)) turns[turns.length - 1] = t;
    } else {
      turns.push(t);
    }
  }
  return turns;
}

export interface GuideFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestamp: number;
}

export type GuideEvent =
  | { type: 'off-route'; distance: number }
  | { type: 'back-on-route' }
  | { type: 'turn'; turn: Turn; distance: number }
  | { type: 'arrived' };

export interface GuideState {
  /** Metres from the line, or null before the first fix. */
  offBy: number | null;
  offRoute: boolean;
  /** Metres along the route at the nearest point. */
  along: number;
  remaining: number;
  /** The next turn ahead, and how far. */
  nextTurn: { turn: Turn; distance: number } | null;
  /** The nearest point on the line. */
  snapped: [number, number] | null;
  arrived: boolean;
}

/** Follows one route, fix by fix. */
export class RouteGuide {
  readonly cumulative: number[];
  readonly length: number;
  readonly turns: Turn[];
  private index: number | null = null;
  private offCount = 0;
  private alerted = new Set<number>();
  state: GuideState;

  constructor(
    readonly coords: readonly Coord[],
    public threshold = OFF_ROUTE_DEFAULT_M,
  ) {
    this.cumulative = cumulativeDistances(coords);
    this.length = this.cumulative[this.cumulative.length - 1] ?? 0;
    this.turns = findTurns(coords);
    this.state = { offBy: null, offRoute: false, along: 0, remaining: this.length, nextTurn: null, snapped: null, arrived: false };
  }

  /** Folds in a fix; returns what should be said about it. */
  update(fix: GuideFix): GuideEvent[] {
    const events: GuideEvent[] = [];
    if (this.coords.length < 2) return events;
    const proj = this.locate(fix);
    if (!proj) return events;
    this.index = proj.index;
    const wasOff = this.state.offRoute;
    // A fix too vague to tell is not counted either way.
    const trustworthy = fix.accuracyMeters <= Math.max(this.threshold, 25);
    let offRoute = wasOff;
    if (trustworthy) {
      if (proj.distance > this.threshold) {
        this.offCount += 1;
        if (this.offCount >= OFF_ROUTE_FIXES) offRoute = true;
      } else {
        this.offCount = 0;
        if (proj.distance <= this.threshold * BACK_ON_SHARE) offRoute = false;
      }
    }
    if (offRoute && !wasOff) events.push({ type: 'off-route', distance: proj.distance });
    if (!offRoute && wasOff) events.push({ type: 'back-on-route' });

    const along = proj.along;
    const next = this.turns.find((t) => t.along > along - 5);
    const nextTurn = next ? { turn: next, distance: Math.max(0, next.along - along) } : null;
    if (!offRoute && nextTurn && nextTurn.distance <= TURN_ALERT_M && !this.alerted.has(nextTurn.turn.along)) {
      this.alerted.add(nextTurn.turn.along);
      events.push({ type: 'turn', turn: nextTurn.turn, distance: nextTurn.distance });
    }
    const remaining = Math.max(0, this.length - along);
    const arrived = this.state.arrived || (remaining <= ARRIVE_M && along >= this.length * 0.8 && proj.distance <= this.threshold);
    if (arrived && !this.state.arrived) events.push({ type: 'arrived' });

    this.state = { offBy: proj.distance, offRoute, along, remaining, nextTurn, snapped: proj.point, arrived };
    return events;
  }

  /**
   * The nearest point of the line, looked for just behind and ahead of the
   * last one first, so an out-and-back or a loop that crosses itself keeps
   * to the right leg. Off the line there, the whole line is searched.
   */
  private locate(fix: GuideFix) {
    const { latitude: lat, longitude: lon } = fix;
    if (this.index !== null) {
      const at = this.cumulative[this.index] ?? 0;
      const from = this.indexAt(at - SEARCH_BEHIND_M);
      const to = this.indexAt(at + SEARCH_AHEAD_M) + 1;
      const near = projectOnLine(lat, lon, this.coords, this.cumulative, from, to);
      if (near && near.distance <= this.threshold) return near;
    }
    return projectOnLine(lat, lon, this.coords, this.cumulative);
  }

  private indexAt(meters: number): number {
    const m = Math.max(0, Math.min(this.length, meters));
    let lo = 0;
    let hi = this.cumulative.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((this.cumulative[mid] ?? 0) <= m) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /** The point at a distance along the route. */
  pointAt(meters: number): [number, number] | null {
    return pointAlong(this.coords, this.cumulative, meters)?.point ?? null;
  }
}

const TURN_WORDS: Record<TurnDirection, string> = {
  'slight-left': 'Bear left',
  left: 'Turn left',
  'sharp-left': 'Sharp left',
  'slight-right': 'Bear right',
  right: 'Turn right',
  'sharp-right': 'Sharp right',
  'u-turn': 'Turn back',
};

/** "Turn left", "Bear right": a turn in words, for the banner and the notification. */
export const turnWords = (d: TurnDirection) => TURN_WORDS[d];
