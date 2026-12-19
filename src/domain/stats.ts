// ============================================================
// The numbers of an activity, worked out point by point, so the same
// arithmetic drives the live HUD and the summary afterwards.
//
// GPS wanders: standing still it draws a scribble a few metres wide,
// and its altitude is worse. So distance only grows once the position
// has moved further than the fix's own uncertainty, poor fixes are left
// out, altitude is smoothed and climbs are counted with hysteresis.
// ============================================================

import { distance } from './geo';
import { PositionFilter } from './smoothing';
import type { ActivityType, TrackPoint } from './model';

/** Fixes worse than this are drawn but never counted. */
export const MAX_ACCURACY_M = 35;
/** A gap longer than this between two fixes is not counted as moving. */
const MAX_MOVING_GAP_MS = 60_000;
/** Speed under which an interval counts as stopped. */
export const MOVING_SPEED: Record<ActivityType, number> = { run: 1.0, hike: 0.35 };
/** Climb that has to build up before it counts (hysteresis), per altitude source. */
export const CLIMB_THRESHOLD = { barometric: 1.5, gps: 5 };
/** The current pace looks back over this much time. */
const PACE_WINDOW_MS = 30_000;
/** Grade looks back over this much horizontal distance. */
const GRADE_WINDOW_M = 60;

export interface Split {
  /** 1-based. */
  index: number;
  /** Length of this split: a full unit, or the remainder for the last one. */
  meters: number;
  /** Time spent on it, pauses left out. */
  ms: number;
  /** Climb and descent within it. */
  gain: number;
  loss: number;
  /** Whether it is a full unit (the last one usually isn't). */
  complete: boolean;
}

export interface LiveStats {
  distance: number;
  /** Wall-clock time recorded, pauses left out. */
  elapsedMs: number;
  movingMs: number;
  gain: number;
  loss: number;
  /** Smoothed current altitude, or null. */
  altitude: number | null;
  /** Speed over the last half minute, m/s, or null when stopped or unknown. */
  currentSpeed: number | null;
  /** Average over moving time, m/s. */
  averageSpeed: number | null;
  /** Rise over run across the last stretch, as a fraction (0.08 is 8%), or null. */
  grade: number | null;
  /** Highest and lowest smoothed altitude. */
  maxAltitude: number | null;
  minAltitude: number | null;
  /** Time of the last counted fix. */
  lastTimestamp: number | null;
  moving: boolean;
}

interface Anchor {
  lat: number;
  lon: number;
  t: number;
  /** Distance travelled when this anchor was set. */
  d: number;
}

/** A small median filter, then a light exponential smoothing: barometer and GPS altitude both need it. */
class AltitudeSmoother {
  private window: number[] = [];
  private value: number | null = null;
  constructor(
    private readonly size = 5,
    private readonly alpha = 0.35,
  ) {}
  push(alt: number): number {
    this.window.push(alt);
    if (this.window.length > this.size) this.window.shift();
    const sorted = [...this.window].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1]!;
    this.value = this.value === null ? median : this.value + this.alpha * (median - this.value);
    return this.value;
  }
  /**
   * Catches up with the last height, without the lag, so that climb less
   * descent comes out at the finish's height less the start's.
   */
  settle(): number | null {
    const last = this.window[this.window.length - 1];
    if (last === undefined) return null;
    this.value = last;
    return last;
  }
  reset(): void {
    this.window = [];
  }
}

/**
 * Climb and descent from a run of heights: the one rule for activities and
 * routes alike, so the same file always gives the same figure. Heights are
 * smoothed, then a rise or fall only counts once it passes the threshold
 * (hysteresis), which keeps GPS and DEM noise out of the total.
 */
export class ClimbCounter {
  gain = 0;
  loss = 0;
  private smoother = new AltitudeSmoother();
  private ref: number | null = null;

  constructor(private readonly threshold = CLIMB_THRESHOLD.gps) {}

  /** Folds in a raw height and returns the smoothed one. */
  push(raw: number): number {
    const alt = this.smoother.push(raw);
    this.count(alt);
    return alt;
  }

  private count(alt: number): void {
    if (this.ref === null) {
      this.ref = alt;
      return;
    }
    const diff = alt - this.ref;
    if (diff >= this.threshold) {
      this.gain += diff;
      this.ref = alt;
    } else if (diff <= -this.threshold) {
      this.loss -= diff;
      this.ref = alt;
    }
  }

  /**
   * The end of a stretch: smoothing lags a little behind the heights, so
   * without this the last part of a climb into the finish went uncounted.
   */
  settle(): void {
    const alt = this.smoother.settle();
    if (alt !== null) this.count(alt);
  }

  /** A break in the line (a pause, the next track of a file): the stretch so far is settled and smoothing starts over; the count goes on. */
  break(): void {
    this.settle();
    this.smoother.reset();
  }
}

export const climbThreshold = (barometric: boolean) => (barometric ? CLIMB_THRESHOLD.barometric : CLIMB_THRESHOLD.gps);

/**
 * Accumulates an activity's statistics as points arrive, in time order.
 * `splitUnit` is 1000 (km) or 1609.344 (mi).
 */
export class StatsAccumulator {
  distance = 0;
  movingMs = 0;
  elapsedMs = 0;
  gain = 0;
  loss = 0;
  readonly splits: Split[] = [];
  /** [distance, smoothed altitude] at each counted step, for the elevation chart. */
  readonly profile: [number, number][] = [];

  private last: TrackPoint | null = null;
  private anchor: Anchor | null = null;
  private segment = -1;
  private climb: ClimbCounter;
  private filter: PositionFilter;
  private lastGood: TrackPoint | null = null;
  private rejected = 0;
  private altitude: number | null = null;
  private maxAlt: number | null = null;
  private minAlt: number | null = null;
  /** Recent anchors: for current speed and grade. */
  private recent: { t: number; d: number; alt: number | null }[] = [];
  private splitStart = { d: 0, ms: 0, gain: 0, loss: 0 };
  private moving = false;
  private lastCounted: number | null = null;

  constructor(
    readonly type: ActivityType,
    readonly splitUnit = 1000,
    readonly barometric = false,
  ) {
    this.filter = new PositionFilter(type === 'run' ? 4 : 2);
    this.climb = new ClimbCounter(climbThreshold(barometric));
  }

  /** The last point is in: the climb catches up with it. */
  finish(): void {
    this.climb.settle();
    this.gain = this.climb.gain;
    this.loss = this.climb.loss;
  }

  /** Adds the next point. Points out of order are ignored. */
  add(p: TrackPoint): void {
    if (this.last && p.timestamp <= this.last.timestamp) return;
    const newSegment = p.segment !== this.segment;
    if (newSegment) {
      // A pause or a gap in recording: start fresh from here, without a line from the last point.
      this.segment = p.segment;
      this.anchor = null;
      this.climb.break();
      this.filter.reset();
      this.lastGood = null;
      this.recent = [];
    } else if (this.last) {
      this.elapsedMs += p.timestamp - this.last.timestamp;
    }
    this.last = p;
    if (p.accuracyMeters > MAX_ACCURACY_M) return;
    this.lastCounted = p.timestamp;

    // A fix that jumped impossibly far from the last good one is a glitch,
    // and kept out of the filter too. Three in a row are believed: the
    // phone really is somewhere else (out of a tunnel, say).
    if (this.lastGood && !newSegment) {
      const dt = (p.timestamp - this.lastGood.timestamp) / 1000;
      const jump = distance(this.lastGood.latitude, this.lastGood.longitude, p.latitude, p.longitude);
      if (jump > 50 && jump / Math.max(dt, 1) > (this.type === 'run' ? 12 : 8) && this.rejected < 2) {
        this.rejected += 1;
        return;
      }
      if (this.rejected >= 2) this.filter.reset();
    }
    this.rejected = 0;
    this.lastGood = p;
    if (p.altitudeMeters !== null && Number.isFinite(p.altitudeMeters)) this.addAltitude(p.altitudeMeters);
    const [lat, lon] = this.filter.push(p.latitude, p.longitude, p.accuracyMeters, p.timestamp);

    if (!this.anchor) {
      this.anchor = { lat, lon, t: p.timestamp, d: this.distance };
      this.recent.push({ t: p.timestamp, d: this.distance, alt: this.altitude });
      if (this.altitude !== null && this.profile.length === 0) this.profile.push([0, this.altitude]);
      return;
    }

    const step = distance(this.anchor.lat, this.anchor.lon, lat, lon);
    const dt = p.timestamp - this.anchor.t;
    // Movement smaller than the fix's own uncertainty is noise, unless the
    // phone says it is moving (its Doppler speed is far steadier than position).
    const jitter = Math.max(2, Math.min(12, p.accuracyMeters * 0.5));
    const reportedMoving = p.speedMps !== null && p.speedMps >= MOVING_SPEED[this.type];
    if (step < jitter && !(reportedMoving && step >= 1)) {
      this.moving = reportedMoving;
      // Long enough standing still: stopped.
      if (dt > 10_000) this.moving = false;
      return;
    }

    const speed = dt > 0 ? step / (dt / 1000) : 0;
    const isMoving = dt <= MAX_MOVING_GAP_MS && (speed >= MOVING_SPEED[this.type] || reportedMoving);
    const before = this.distance;
    this.distance += step;
    if (isMoving) this.movingMs += dt;
    this.moving = isMoving;
    this.anchor = { lat, lon, t: p.timestamp, d: this.distance };
    this.recent.push({ t: p.timestamp, d: this.distance, alt: this.altitude });
    this.trimRecent(p.timestamp);
    if (this.altitude !== null) this.profile.push([this.distance, this.altitude]);
    this.crossSplits(before, dt, isMoving);
  }

  private addAltitude(raw: number): void {
    const alt = this.climb.push(raw);
    this.altitude = alt;
    this.gain = this.climb.gain;
    this.loss = this.climb.loss;
    if (this.maxAlt === null || alt > this.maxAlt) this.maxAlt = alt;
    if (this.minAlt === null || alt < this.minAlt) this.minAlt = alt;
  }

  private trimRecent(now: number): void {
    // Keep enough for both windows: half a minute, and the last stretch for grade.
    const lastD = this.distance;
    while (this.recent.length > 2 && now - this.recent[1]!.t > PACE_WINDOW_MS && lastD - this.recent[1]!.d > GRADE_WINDOW_M) this.recent.shift();
  }

  private crossSplits(before: number, dt: number, isMoving: boolean): void {
    const unit = this.splitUnit;
    const stepMs = isMoving ? dt : 0;
    // Moving time before this step; a boundary inside the step is reached
    // part of the way through it.
    const m0 = this.movingMs - stepMs;
    const span = this.distance - before;
    for (let k = Math.floor(before / unit) + 1; k * unit <= this.distance; k++) {
      const boundary = k * unit;
      const at = m0 + stepMs * (span > 0 ? (boundary - before) / span : 1);
      this.splits.push({
        index: this.splits.length + 1,
        meters: unit,
        ms: Math.max(0, at - this.splitStart.ms),
        gain: this.gain - this.splitStart.gain,
        loss: this.loss - this.splitStart.loss,
        complete: true,
      });
      this.splitStart = { d: boundary, ms: at, gain: this.gain, loss: this.loss };
    }
  }

  /** Every split, with the part-finished last one if there is one. */
  allSplits(): Split[] {
    const rest = this.distance - this.splitStart.d;
    if (rest < 10) return [...this.splits];
    return [
      ...this.splits,
      {
        index: this.splits.length + 1,
        meters: rest,
        ms: this.movingMs - this.splitStart.ms,
        gain: this.gain - this.splitStart.gain,
        loss: this.loss - this.splitStart.loss,
        complete: false,
      },
    ];
  }

  snapshot(now?: number): LiveStats {
    const recent = this.recent;
    const first = recent[0];
    const lastR = recent[recent.length - 1];
    let currentSpeed: number | null = null;
    if (first && lastR && this.moving) {
      // The window's start: the oldest anchor within half a minute.
      const windowStart = recent.find((r) => lastR.t - r.t <= PACE_WINDOW_MS) ?? first;
      const dt = (lastR.t - windowStart.t) / 1000;
      if (dt >= 3) currentSpeed = (lastR.d - windowStart.d) / dt;
    }
    let grade: number | null = null;
    if (lastR && lastR.alt !== null) {
      const back = [...recent].reverse().find((r) => lastR.d - r.d >= GRADE_WINDOW_M * 0.6 && r.alt !== null);
      if (back && back.alt !== null) grade = (lastR.alt - back.alt) / (lastR.d - back.d);
    }
    const stale = now !== undefined && this.lastCounted !== null && now - this.lastCounted > 15_000;
    return {
      distance: this.distance,
      elapsedMs: this.elapsedMs,
      movingMs: this.movingMs,
      gain: this.gain,
      loss: this.loss,
      altitude: this.altitude,
      currentSpeed: stale ? null : currentSpeed,
      averageSpeed: this.movingMs > 0 ? this.distance / (this.movingMs / 1000) : null,
      grade,
      maxAltitude: this.maxAlt,
      minAltitude: this.minAlt,
      lastTimestamp: this.lastCounted,
      moving: stale ? false : this.moving,
    };
  }
}

/** Every statistic of a finished list of points. */
export function computeStats(points: readonly TrackPoint[], type: ActivityType, splitUnit = 1000, barometric = false) {
  const acc = new StatsAccumulator(type, splitUnit, barometric);
  for (const p of points) acc.add(p);
  acc.finish();
  return { stats: acc.snapshot(), splits: acc.allSplits(), profile: acc.profile };
}

/** Thins a profile to at most `max` points for drawing, keeping peaks and dips. */
export function thinProfile(profile: readonly [number, number][], max = 400): [number, number][] {
  if (profile.length <= max) return [...profile];
  const bucket = profile.length / (max / 2);
  const out: [number, number][] = [];
  for (let b = 0; b < profile.length; b += bucket) {
    const slice = profile.slice(Math.floor(b), Math.floor(b + bucket));
    if (!slice.length) continue;
    let lo = slice[0]!;
    let hi = slice[0]!;
    for (const p of slice) {
      if (p[1] < lo[1]) lo = p;
      if (p[1] > hi[1]) hi = p;
    }
    if (lo[0] <= hi[0]) out.push(lo, hi);
    else out.push(hi, lo);
  }
  const last = profile[profile.length - 1]!;
  if (out[out.length - 1] !== last) out.push(last);
  return out.filter((p, i) => i === 0 || p !== out[i - 1]);
}

/** Gain and loss along lines with heights (a route, a file's tracks), by the same rule as a recording. */
export function linesClimb(lines: readonly (readonly (number | null | undefined)[])[], barometric = false): { gain: number; loss: number; hasHeights: boolean } {
  const counter = new ClimbCounter(climbThreshold(barometric));
  let hasHeights = false;
  for (const heights of lines) {
    counter.break();
    for (const e of heights) {
      if (e === null || e === undefined || !Number.isFinite(e)) continue;
      hasHeights = true;
      counter.push(e);
    }
  }
  counter.settle();
  return { gain: counter.gain, loss: counter.loss, hasHeights };
}

/** Gain and loss along one line with heights. */
export function lineClimb(elevations: readonly (number | null | undefined)[], barometric = false): { gain: number; loss: number } {
  const { gain, loss } = linesClimb([elevations], barometric);
  return { gain, loss };
}

/** Walking pace on the flat in Naismith's rule: 5 km/h. */
const NAISMITH_MPS = 5000 / 3600;
/** A runner's pace before there are runs to learn from: 6:00 per km. */
export const DEFAULT_RUN_MPS = 1000 / 360;

/**
 * How long a route should take. A hike follows Naismith's rule: an hour
 * per 5 km, and an hour more for each 600 m of climb. A run goes at the
 * runner's own recent average speed (m/s), the climb already in it.
 */
export function estimateMs(distanceM: number, climbM: number, type: ActivityType, runSpeed: number | null = null): number {
  if (type === 'hike') return (distanceM / NAISMITH_MPS + (Math.max(0, climbM) / 600) * 3600) * 1000;
  const speed = runSpeed && runSpeed > 0.5 ? runSpeed : DEFAULT_RUN_MPS;
  return (distanceM / speed) * 1000;
}

/** The average moving speed of the latest runs (up to five), or null with none. */
export function recentRunSpeed(sessions: readonly { type: ActivityType; totalDistanceMeters: number; movingTimeMs: number; startTime: number }[]): number | null {
  const runs = sessions
    .filter((s) => s.type === 'run' && s.movingTimeMs > 60_000 && s.totalDistanceMeters > 500)
    .sort((a, b) => b.startTime - a.startTime)
    .slice(0, 5);
  if (!runs.length) return null;
  const meters = runs.reduce((a, s) => a + s.totalDistanceMeters, 0);
  const ms = runs.reduce((a, s) => a + s.movingTimeMs, 0);
  return meters / (ms / 1000);
}

/**
 * How long the rest of a route should take, on the walker's own form so
 * far: the rule's estimate for what's left, scaled by how the time taken
 * compares with the rule's estimate for what's done (once there's enough
 * done to tell, and within reason).
 */
export function remainingMs(
  left: { distanceM: number; climbM: number },
  done: { distanceM: number; climbM: number; movingMs: number },
  type: ActivityType,
  runSpeed: number | null = null,
): number {
  const base = estimateMs(left.distanceM, left.climbM, type, runSpeed);
  if (done.distanceM < 1000 || done.movingMs < 10 * 60_000) return base;
  const expected = estimateMs(done.distanceM, done.climbM, type, runSpeed);
  const form = Math.min(2.5, Math.max(0.4, done.movingMs / Math.max(1, expected)));
  return base * form;
}
