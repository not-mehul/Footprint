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

import { bearing, cumulativeDistances, distance, pointAlong, projectOnLine, resample, reverseLine, simplifyIndices, turnAngle } from './geo';
import type { Coord } from './model';

/** Default off-route distance (the plan's 40 m). */
export const OFF_ROUTE_DEFAULT_M = 40;
/** A bend sharper than this is a turn worth calling. */
export const TURN_MIN_ANGLE = 45;
/** How far ahead of a turn it is called. */
export const TURN_ALERT_M = 30;
/** GPS wander smaller than this is taken out of a line before its bends are looked for. */
const TURN_SIMPLIFY_M = 12;
/** A bend is judged on the bearing this far before it against this far after it. */
const TURN_LOOK_M = 60;
const TURN_STEP_M = 10;
/** Consecutive fixes off the line before it counts: one wild fix never alarms. */
const OFF_ROUTE_FIXES = 2;
/** Back on route once within this share of the threshold (hysteresis). */
const BACK_ON_SHARE = 0.75;
/** How far along the line the next fix is looked for, before searching all of it. */
const SEARCH_AHEAD_M = 400;
const SEARCH_BEHIND_M = 60;
/** The nearby leg is kept unless another is this much nearer (a loop's start, a crossing). */
const LOCAL_SLACK_M = 15;
/** Within this of the end, and most of the way along, the route is done. */
const ARRIVE_M = 25;
/** Progress along the line is counted in steps of this, so standing still doesn't count. */
const STEP_M = 10;
/** A move along the line bigger than this is a jump to another leg, not walking. */
const JUMP_M = 150;
/** Steps the same way that settle which way the walker is going, and that turn it round. */
const SETTLE_STEPS = 2;
const TURN_ROUND_STEPS = 4;

export type TurnDirection = 'slight-left' | 'left' | 'sharp-left' | 'slight-right' | 'right' | 'sharp-right' | 'u-turn' | 'keep-left' | 'keep-right';

export interface Turn {
  /** Metres from the start of the line it was found on. */
  along: number;
  /** Signed: negative is left. */
  angle: number;
  direction: TurnDirection;
  point: [number, number];
  /** Said out loud (and buzzed). A bend on a trail with no junction is only shown. */
  announce: boolean;
}

/** Where to call turns, for each way along the route. */
export interface GuideCues {
  forward: Turn[];
  reverse: Turn[];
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
 * The bends of a line, from its shape alone. GPS wander is taken out first
 * (simplified to 12 m), then every 10 m the bearing over the 60 m before is
 * compared with the 60 m after, and neighbouring samples of one bend are
 * merged into its sharpest. A track recorded under trees gives no false
 * bends this way; a real corner or switchback still shows.
 */
export function findTurns(coords: readonly Coord[], minAngle = TURN_MIN_ANGLE): Turn[] {
  if (coords.length < 2) return [];
  const kept = simplifyIndices(coords, TURN_SIMPLIFY_M);
  const simple = kept.map((i) => coords[i]!);
  const cumSimple = cumulativeDistances(simple);
  const cum = cumulativeDistances(coords);
  const pts = resample(simple, TURN_STEP_M);
  const look = Math.round(TURN_LOOK_M / TURN_STEP_M);
  if (pts.length < 2 * look + 1) return [];
  const candidates: { at: number; angle: number; point: [number, number] }[] = [];
  for (let i = look; i < pts.length - look; i++) {
    const a = pts[i - look]!;
    const b = pts[i]!;
    const c = pts[i + look]!;
    if (distance(a[1], a[0], b[1], b[0]) < TURN_LOOK_M / 3 || distance(b[1], b[0], c[1], c[0]) < TURN_LOOK_M / 3) continue;
    const angle = turnAngle(bearing(a[1], a[0], b[1], b[0]), bearing(b[1], b[0], c[1], c[0]));
    if (Math.abs(angle) >= minAngle) candidates.push({ at: i * TURN_STEP_M, angle, point: b });
  }
  const merged: typeof candidates = [];
  for (const t of candidates) {
    const prev = merged[merged.length - 1];
    if (prev && t.at - prev.at <= 1.5 * TURN_LOOK_M && Math.sign(t.angle) === Math.sign(prev.angle)) {
      if (Math.abs(t.angle) > Math.abs(prev.angle)) merged[merged.length - 1] = t;
    } else {
      merged.push(t);
    }
  }
  // Back onto the line as given: its own distance along, which wander makes longer.
  return merged.map((t) => {
    let k = 0;
    while (k < cumSimple.length - 2 && cumSimple[k + 1]! <= t.at) k++;
    const p = projectOnLine(t.point[1], t.point[0], coords, cum, kept[k]!, kept[k + 1]!);
    return { along: p?.along ?? t.at, angle: t.angle, direction: turnDirection(t.angle), point: t.point, announce: true };
  });
}

/** Turns from the line's shape, both ways: what the guide uses until junctions are known. */
export function geometricCues(coords: readonly Coord[]): GuideCues {
  return { forward: findTurns(coords), reverse: findTurns(reverseLine(coords)) };
}

export interface GuideFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestamp: number;
}

export type GuideEvent =
  | { type: 'joined' }
  | { type: 'off-route'; distance: number }
  | { type: 'back-on-route' }
  | { type: 'turn'; turn: Turn; distance: number }
  | { type: 'arrived' };

export interface GuideState {
  /** Metres from the line, or null before the first fix. */
  offBy: number | null;
  offRoute: boolean;
  /** Whether the walker has reached the line yet; off-route waits for this. */
  joined: boolean;
  /** Before joining: the way to the start (or to the nearest part, when that is much closer). */
  approach: { distance: number; bearing: number; toStart: boolean } | null;
  /** 1 along the line as drawn, -1 against it, null until it's clear. */
  direction: 1 | -1 | null;
  /** Metres along the line as drawn, at the nearest point. */
  along: number;
  /** Metres covered the way the walker is going. */
  progress: number;
  remaining: number;
  /** The next turn ahead, and how far. */
  nextTurn: { turn: Turn; distance: number } | null;
  /** The nearest point on the line. */
  snapped: [number, number] | null;
  arrived: boolean;
}

/** Follows one route, fix by fix, whichever way it is walked. */
export class RouteGuide {
  readonly cumulative: number[];
  readonly length: number;
  private cues: GuideCues;
  private index: number | null = null;
  private offCount = 0;
  private alerted = new Set<string>();
  private anchor: number | null = null;
  private streak = 0;
  private streakM = 0;
  private startProgress = 0;
  state: GuideState;

  constructor(
    readonly coords: readonly Coord[],
    public threshold = OFF_ROUTE_DEFAULT_M,
    cues?: GuideCues,
  ) {
    this.cumulative = cumulativeDistances(coords);
    this.length = this.cumulative[this.cumulative.length - 1] ?? 0;
    this.cues = cues ?? geometricCues(coords);
    this.state = { offBy: null, offRoute: false, joined: false, approach: null, direction: null, along: 0, progress: 0, remaining: this.length, nextTurn: null, snapped: null, arrived: false };
  }

  /** The turns along the way the walker is going (forward until that's known). */
  get turns(): Turn[] {
    return this.state.direction === -1 ? this.cues.reverse : this.cues.forward;
  }

  /** Better cues arrived (the junctions, once the trail network was read). */
  setCues(cues: GuideCues): void {
    this.cues = cues;
  }

  /** Folds in a fix; returns what should be said about it. */
  update(fix: GuideFix): GuideEvent[] {
    const events: GuideEvent[] = [];
    if (this.coords.length < 2) return events;
    const proj = this.locate(fix);
    if (!proj) return events;
    this.index = proj.index;
    // A fix too vague to tell is not counted either way.
    const trustworthy = fix.accuracyMeters <= Math.max(this.threshold, 25);
    const near = proj.distance <= this.threshold;

    let joined = this.state.joined;
    if (!joined && trustworthy && near) {
      joined = true;
      events.push({ type: 'joined' });
    }

    const wasOff = this.state.offRoute;
    let offRoute = wasOff;
    if (joined && trustworthy) {
      if (!near) {
        this.offCount += 1;
        if (this.offCount >= OFF_ROUTE_FIXES) offRoute = true;
      } else {
        this.offCount = 0;
        if (proj.distance <= this.threshold * BACK_ON_SHARE) offRoute = false;
      }
    }
    if (offRoute && !wasOff) events.push({ type: 'off-route', distance: proj.distance });
    if (!offRoute && wasOff) events.push({ type: 'back-on-route' });

    const direction = trustworthy && near ? this.trackDirection(proj.along) : this.state.direction;
    const along = proj.along;
    const progress = direction === -1 ? this.length - along : along;
    const remaining = Math.max(0, this.length - progress);

    const turns = direction === -1 ? this.cues.reverse : this.cues.forward;
    const next = turns.find((t) => t.along > progress - 5);
    const nextTurn = next ? { turn: next, distance: Math.max(0, next.along - progress) } : null;
    const key = nextTurn ? `${direction}:${nextTurn.turn.along}` : '';
    if (direction !== null && joined && !offRoute && nextTurn && nextTurn.turn.announce && nextTurn.distance <= TURN_ALERT_M && !this.alerted.has(key)) {
      this.alerted.add(key);
      events.push({ type: 'turn', turn: nextTurn.turn, distance: nextTurn.distance });
    }

    const covered = progress - this.startProgress;
    const enough = Math.min(this.length * 0.5, (this.length - this.startProgress) * 0.8);
    const arrived = this.state.arrived || (direction !== null && near && remaining <= ARRIVE_M && covered >= enough);
    if (arrived && !this.state.arrived) events.push({ type: 'arrived' });

    this.state = {
      offBy: proj.distance,
      offRoute,
      joined,
      approach: joined ? null : this.approachFrom(fix, proj.distance, proj.point),
      direction,
      along,
      progress,
      remaining,
      nextTurn,
      snapped: proj.point,
      arrived,
    };
    return events;
  }

  /**
   * Which way the walker is going, from steps of 10 m along the line. Two
   * steps the same way settle it; four the other way turn it round (an
   * abandoned walk heading back). A jump to another leg starts the count
   * again, and wander while standing still rarely makes 10 m one way.
   */
  private trackDirection(along: number): 1 | -1 | null {
    let direction = this.state.direction;
    if (this.anchor === null || Math.abs(along - this.anchor) > JUMP_M) {
      this.anchor = along;
      this.streak = 0;
      this.streakM = 0;
      return direction;
    }
    const step = along - this.anchor;
    if (Math.abs(step) < STEP_M) return direction;
    this.anchor = along;
    const sign = Math.sign(step);
    if (Math.sign(this.streak) === sign) {
      this.streak += sign;
      this.streakM += Math.abs(step);
    } else {
      this.streak = sign;
      this.streakM = Math.abs(step);
    }
    const settled = direction === null && Math.abs(this.streak) >= SETTLE_STEPS;
    const turnedRound = direction !== null && sign !== direction && Math.abs(this.streak) >= TURN_ROUND_STEPS;
    if (settled || turnedRound) {
      direction = sign as 1 | -1;
      const progress = direction === -1 ? this.length - along : along;
      this.startProgress = Math.max(0, progress - this.streakM);
    }
    return direction;
  }

  private approachFrom(fix: GuideFix, nearest: number, point: [number, number]): GuideState['approach'] {
    const start = this.coords[0]!;
    const toStart = distance(fix.latitude, fix.longitude, start[1], start[0]);
    const useStart = toStart <= nearest + Math.max(100, toStart * 0.25);
    const target = useStart ? [start[0], start[1]] : point;
    return {
      distance: useStart ? toStart : nearest,
      bearing: bearing(fix.latitude, fix.longitude, target[1]!, target[0]!),
      toStart: useStart,
    };
  }

  /**
   * The nearest point of the line, looked for just behind and ahead of the
   * last one first (ahead the way the walker is going), so an out-and-back
   * or a loop that crosses itself keeps to the right leg. The nearby leg
   * wins unless another part of the line is clearly nearer.
   */
  private locate(fix: GuideFix) {
    const { latitude: lat, longitude: lon } = fix;
    const all = projectOnLine(lat, lon, this.coords, this.cumulative);
    if (this.index === null || !all) return all;
    const at = this.state.along;
    const forward = this.state.direction !== -1;
    const fits = (p: ReturnType<typeof projectOnLine>) => !!p && p.distance <= this.threshold && p.distance <= all.distance + LOCAL_SLACK_M;
    // Carrying on the same way first: where an out-and-back doubles back on
    // itself, the walker is on the way back, not walking the way out backwards.
    const onward = forward ? this.projectWithin(lat, lon, at - 5, at + SEARCH_AHEAD_M, at) : this.projectWithin(lat, lon, at - SEARCH_AHEAD_M, at + 5, at);
    if (fits(onward)) return onward;
    const back = forward ? SEARCH_BEHIND_M : SEARCH_AHEAD_M;
    const ahead = forward ? SEARCH_AHEAD_M : SEARCH_BEHIND_M;
    const near = projectOnLine(lat, lon, this.coords, this.cumulative, this.indexAt(at - back), this.indexAt(at + ahead) + 1);
    return fits(near) ? near : all;
  }

  /**
   * The nearest point of the line between two distances along it. Where
   * the line passes the same spot twice (an out-and-back), the pass that
   * comes next along it wins over a later one.
   */
  private projectWithin(lat: number, lon: number, fromM: number, toM: number, at: number) {
    const found: NonNullable<ReturnType<typeof projectOnLine>>[] = [];
    const last = Math.min(this.coords.length - 2, this.indexAt(toM));
    for (let i = this.indexAt(fromM); i <= last; i++) {
      const p = projectOnLine(lat, lon, this.coords, this.cumulative, i, i + 1);
      if (p && p.along >= fromM && p.along <= toM) found.push(p);
    }
    if (!found.length) return null;
    const nearest = Math.min(...found.map((p) => p.distance));
    return found.filter((p) => p.distance <= nearest + 5).reduce((a, b) => (Math.abs(b.along - at) < Math.abs(a.along - at) ? b : a));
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

  /** The point at a distance along the route as drawn. */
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
  'keep-left': 'Keep left',
  'keep-right': 'Keep right',
};

/** Whether a turn goes left, for its arrow. */
export const isLeft = (t: Turn) => t.direction === 'keep-left' || (t.direction !== 'keep-right' && t.angle < 0);

/** "Turn left", "Bear right": a turn in words, for the banner and the notification. */
export const turnWords = (d: TurnDirection) => TURN_WORDS[d];
