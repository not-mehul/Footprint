import { destination } from '../../src/domain/geo';
import type { Coord, TrackPoint } from '../../src/domain/model';

/** A straight walk north from a start, one fix every `everyMs`, at `speed` m/s. */
export function walk(opts: {
  start?: [number, number];
  bearing?: number;
  speed?: number;
  seconds: number;
  everyMs?: number;
  t0?: number;
  climbPerMeter?: number;
  accuracy?: number;
  segment?: number;
  sessionId?: string;
}): TrackPoint[] {
  const { start = [51.5, -0.12], bearing = 0, speed = 3, seconds, everyMs = 1000, t0 = 1_700_000_000_000, climbPerMeter = 0, accuracy = 5, segment = 0, sessionId = 's' } = opts;
  const out: TrackPoint[] = [];
  for (let t = 0; t <= seconds * 1000; t += everyMs) {
    const d = (speed * t) / 1000;
    const [lat, lon] = destination(start[0], start[1], bearing, d);
    out.push({ sessionId, timestamp: t0 + t, latitude: lat, longitude: lon, altitudeMeters: 100 + d * climbPerMeter, accuracyMeters: accuracy, speedMps: speed, segment });
  }
  return out;
}

/** An L-shaped route: `a` metres north, then `b` metres east (a right turn). */
export function lRoute(a = 500, b = 500, start: [number, number] = [51.5, -0.12]): Coord[] {
  const coords: Coord[] = [];
  for (let m = 0; m <= a; m += 50) {
    const [lat, lon] = destination(start[0], start[1], 0, m);
    coords.push([lon, lat]);
  }
  const [clat, clon] = destination(start[0], start[1], 0, a);
  for (let m = 50; m <= b; m += 50) {
    const [lat, lon] = destination(clat, clon, 90, m);
    coords.push([lon, lat]);
  }
  return coords;
}

/** A seeded random number generator, so noisy fixtures are the same every run. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/**
 * A straight 3 km walk north with GPS wander, one fix every 1.3 m (1 Hz at
 * walking pace). The error drifts slowly, as real fixes do: `wander` is its
 * size in metres, `rho` how much each fix keeps of the last one's error.
 */
export function wanderingTrack(wander: number, seed: number, rho = 0.98, start: [number, number] = [57.1, -3.6], lengthM = 3000): Coord[] {
  const r = seeded(seed);
  const gauss = () => {
    let s = 0;
    for (let i = 0; i < 6; i++) s += r();
    return (s - 3) * Math.SQRT2;
  };
  const k = Math.sqrt(1 - rho * rho);
  let ex = 0;
  let ey = 0;
  const out: Coord[] = [];
  for (let d = 0; d < lengthM; d += 1.3) {
    ex = rho * ex + gauss() * wander * k;
    ey = rho * ey + gauss() * wander * k;
    const [lat, lon] = destination(start[0], start[1], 0, d + ey);
    const [, lon2] = destination(lat, lon, 90, ex);
    out.push([lon2, lat]);
  }
  return out;
}

/** Points along a bearing from a start, every `step` metres, [lon, lat]. */
export function straight(start: [number, number], bearingDeg: number, lengthM: number, step = 10): [number, number][] {
  const out: [number, number][] = [];
  for (let m = 0; m <= lengthM; m += step) {
    const [lat, lon] = destination(start[0], start[1], bearingDeg, m);
    out.push([lon, lat]);
  }
  return out;
}
