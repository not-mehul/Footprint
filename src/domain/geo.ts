// ============================================================
// Geometry on the earth's surface, kept simple and exact enough for
// trails: great-circle distance and bearing, and a local flat
// projection for the short distances navigation works in (a point to
// the nearest stretch of a route, a turn ahead).
// ============================================================

import type { Coord } from './model';

export const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

export interface LatLon {
  latitude: number;
  longitude: number;
}

/** Great-circle distance in metres (haversine). */
export function distance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

export const coordDistance = (a: Coord, b: Coord): number => distance(a[1], a[0], b[1], b[0]);

/** Initial bearing from the first point to the second, 0–360° clockwise from north. */
export function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = lat1 * RAD;
  const φ2 = lat2 * RAD;
  const Δλ = (lon2 - lon1) * RAD;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** The signed change from one bearing to the next, -180 (sharp left) to 180 (sharp right). */
export function turnAngle(from: number, to: number): number {
  let d = (to - from) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/** The point `meters` away from a start along a bearing. */
export function destination(lat: number, lon: number, bearingDeg: number, meters: number): [number, number] {
  const δ = meters / EARTH_RADIUS_M;
  const θ = bearingDeg * RAD;
  const φ1 = lat * RAD;
  const λ1 = lon * RAD;
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return [φ2 / RAD, ((λ2 / RAD + 540) % 360) - 180];
}

/** Length of a line in metres. */
export function lineLength(coords: readonly Coord[]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) total += coordDistance(coords[i - 1]!, coords[i]!);
  return total;
}

/** Distance from the start of the line to each vertex. */
export function cumulativeDistances(coords: readonly Coord[]): number[] {
  const out = new Array<number>(coords.length);
  let total = 0;
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) total += coordDistance(coords[i - 1]!, coords[i]!);
    out[i] = total;
  }
  return out;
}

export type Bounds = [west: number, south: number, east: number, north: number];

export function boundsOf(coords: Iterable<readonly [number, number, ...number[]]>): Bounds | null {
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const c of coords) {
    if (c[0] < w) w = c[0];
    if (c[0] > e) e = c[0];
    if (c[1] < s) s = c[1];
    if (c[1] > n) n = c[1];
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

/**
 * A flat projection in metres around a reference latitude: east and
 * north from (0, 0) at the reference. Good to well under a metre over a
 * few kilometres, which is all navigation asks of it.
 */
export function localProjection(refLat: number, refLon: number) {
  const kx = Math.cos(refLat * RAD) * RAD * EARTH_RADIUS_M;
  const ky = RAD * EARTH_RADIUS_M;
  return {
    toXY: (lat: number, lon: number): [number, number] => [(lon - refLon) * kx, (lat - refLat) * ky],
    toLatLon: (x: number, y: number): [number, number] => [refLat + y / ky, refLon + x / kx],
  };
}

export interface Projection {
  /** Metres from the point to the nearest point of the line. */
  distance: number;
  /** The index of the segment's first vertex. */
  index: number;
  /** 0–1 along that segment. */
  t: number;
  /** Metres from the start of the line to the nearest point. */
  along: number;
  /** The nearest point itself, [lon, lat]. */
  point: [number, number];
}

/**
 * The nearest point of a line to a point, searching segments `from` to
 * `to` (vertex indices). `cumulative` comes from cumulativeDistances.
 */
export function projectOnLine(
  lat: number,
  lon: number,
  coords: readonly Coord[],
  cumulative: readonly number[],
  from = 0,
  to = coords.length - 1,
): Projection | null {
  if (coords.length === 0) return null;
  if (coords.length === 1) {
    const only = coords[0]!;
    return { distance: distance(lat, lon, only[1], only[0]), index: 0, t: 0, along: 0, point: [only[0], only[1]] };
  }
  const proj = localProjection(lat, lon);
  let best: Projection | null = null;
  const start = Math.max(0, from);
  const end = Math.min(coords.length - 1, to);
  for (let i = start; i < end; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const [ax, ay] = proj.toXY(a[1], a[0]);
    const [bx, by] = proj.toXY(b[1], b[0]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    // The point is the origin of the projection.
    let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (!best || d < best.distance) {
      const segLen = (cumulative[i + 1] ?? 0) - (cumulative[i] ?? 0);
      best = {
        distance: d,
        index: i,
        t,
        along: (cumulative[i] ?? 0) + t * segLen,
        point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
      };
    }
  }
  return best;
}

/** The point at a distance along a line, and the bearing of the line there. */
export function pointAlong(coords: readonly Coord[], cumulative: readonly number[], meters: number): { point: [number, number]; index: number; bearing: number } | null {
  if (coords.length < 2) return null;
  const total = cumulative[cumulative.length - 1] ?? 0;
  const m = Math.max(0, Math.min(total, meters));
  let lo = 0;
  let hi = cumulative.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((cumulative[mid] ?? 0) <= m) lo = mid;
    else hi = mid;
  }
  const a = coords[lo]!;
  const b = coords[hi]!;
  const seg = (cumulative[hi] ?? 0) - (cumulative[lo] ?? 0);
  const t = seg > 0 ? (m - (cumulative[lo] ?? 0)) / seg : 0;
  return {
    point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])],
    index: lo,
    bearing: bearing(a[1], a[0], b[1], b[0]),
  };
}

/** Douglas–Peucker simplification to a tolerance in metres. Keeps the ends. */
export function simplify<T extends Coord>(coords: readonly T[], toleranceM: number): T[] {
  return simplifyIndices(coords, toleranceM).map((i) => coords[i]!);
}

/** The indices of the vertices Douglas–Peucker keeps, in order. */
export function simplifyIndices(coords: readonly Coord[], toleranceM: number): number[] {
  if (coords.length <= 2) return coords.map((_, i) => i);
  const first = coords[0]!;
  const proj = localProjection(first[1], first[0]);
  const xy = coords.map((c) => proj.toXY(c[1], c[0]));
  const keep = new Uint8Array(coords.length);
  keep[0] = 1;
  keep[coords.length - 1] = 1;
  const stack: [number, number][] = [[0, coords.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const [ax, ay] = xy[s]!;
    const [bx, by] = xy[e]!;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    let maxD = -1;
    let maxI = -1;
    for (let i = s + 1; i < e; i++) {
      const [px, py] = xy[i]!;
      const d = len > 0 ? Math.abs(dy * px - dx * py + bx * ay - by * ax) / len : Math.hypot(px - ax, py - ay);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxD > toleranceM && maxI > 0) {
      keep[maxI] = 1;
      stack.push([s, maxI], [maxI, e]);
    }
  }
  const out: number[] = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

/** The line run the other way. */
export function reverseLine<T extends Coord>(coords: readonly T[]): T[] {
  return [...coords].reverse();
}

/** A line resampled every `step` metres along it (ends kept), for even spacing. */
export function resample(coords: readonly Coord[], step: number): [number, number][] {
  if (coords.length < 2) return coords.map((c) => [c[0], c[1]]);
  const cum = cumulativeDistances(coords);
  const total = cum[cum.length - 1]!;
  const out: [number, number][] = [];
  for (let m = 0; m < total; m += step) out.push(pointAlong(coords, cum, m)!.point);
  const last = coords[coords.length - 1]!;
  out.push([last[0], last[1]]);
  return out;
}

export function isValidLatLon(lat: unknown, lon: unknown): boolean {
  return typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

/**
 * A line cut down to at most `max` points that keep its shape, for a small
 * thumbnail: simplified at a tolerance that grows with its size, then thinned.
 */
export function lineShape(coords: readonly Coord[], max = 40): [number, number][] {
  if (coords.length < 2) return [];
  const b = boundsOf(coords)!;
  const span = Math.max(distance(b[1], b[0], b[3], b[0]), distance(b[1], b[0], b[1], b[2]), 1);
  let tolerance = span / 120;
  let out = simplify(coords, tolerance);
  while (out.length > max && tolerance < span) {
    tolerance *= 1.6;
    out = simplify(coords, tolerance);
  }
  return out.map((c) => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]);
}
