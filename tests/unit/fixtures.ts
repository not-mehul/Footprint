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
