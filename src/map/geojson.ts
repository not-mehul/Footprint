// Small builders for the GeoJSON the map overlays draw.

import type { Feature, FeatureCollection, Geometry } from 'geojson';
import type { Coord } from '../domain/model';

export type FC = FeatureCollection<Geometry, Record<string, unknown>>;

export const empty = (): FC => ({ type: 'FeatureCollection', features: [] });

export const line = (coords: readonly (Coord | [number, number])[], props: Record<string, unknown> = {}): FC => ({
  type: 'FeatureCollection',
  features: coords.length >= 2 ? [{ type: 'Feature', properties: props, geometry: { type: 'LineString', coordinates: coords.map((c) => [c[0], c[1]]) } }] : [],
});

export const lines = (parts: readonly (readonly [number, number][])[]): FC => ({
  type: 'FeatureCollection',
  features: parts
    .filter((p) => p.length >= 2)
    .map((p): Feature<Geometry, Record<string, unknown>> => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: p.map((c) => [c[0], c[1]]) } })),
});

export const point = (lon: number, lat: number, props: Record<string, unknown> = {}): FC => ({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [lon, lat] } }],
});

export const box = (b: [number, number, number, number]): FC => ({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]], [b[0], b[1]]]] },
    },
  ],
});

/**
 * Start and finish points of the lines in a collection: "start" and
 * "finish", or one "loop" where they come within 40 m of each other.
 */
export function endsOf(fc: FC | undefined, which: 'both' | 'start' | 'none'): FC {
  const parts = (fc?.features ?? []).flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [])).filter((l) => l.length >= 2);
  if (which === 'none' || !parts.length) return empty();
  const first = parts[0]![0]!;
  const lastLine = parts[parts.length - 1]!;
  const last = lastLine[lastLine.length - 1]!;
  const pt = (c: number[], kind: string): Feature<Geometry, Record<string, unknown>> => ({ type: 'Feature', properties: { kind }, geometry: { type: 'Point', coordinates: [c[0]!, c[1]!] } });
  if (which === 'start') return { type: 'FeatureCollection', features: [pt(first, 'start')] };
  // Near enough the same place to be a loop: about 40 m, in degrees at the line's latitude.
  const dLat = (last[1]! - first[1]!) * 111_320;
  const dLon = (last[0]! - first[0]!) * 111_320 * Math.cos((first[1]! * Math.PI) / 180);
  if (Math.hypot(dLat, dLon) < 40) return { type: 'FeatureCollection', features: [pt(first, 'loop')] };
  return { type: 'FeatureCollection', features: [pt(last, 'finish'), pt(first, 'start')] };
}

/**
 * The lines of a collection drawn as far as `t` (0 to 1) of their whole
 * length, measured flat in degrees at the first point's latitude (true
 * enough to pace an animation), the last piece cut where it stops.
 */
export function partialLines(fc: FC, t: number): FC {
  const parts = fc.features.flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []));
  if (t >= 1 || !parts.length) return fc;
  const k = Math.cos(((parts[0]![0]?.[1] ?? 0) * Math.PI) / 180);
  const seg = (a: number[], b: number[]) => Math.hypot((b[0]! - a[0]!) * k, b[1]! - a[1]!);
  const total = parts.reduce((sum, p) => sum + p.slice(1).reduce((s, c, i) => s + seg(p[i]!, c), 0), 0);
  let left = Math.max(0, t) * total;
  const out: number[][][] = [];
  for (const p of parts) {
    if (left <= 0) break;
    const kept: number[][] = [p[0]!];
    for (let i = 1; i < p.length; i++) {
      const d = seg(p[i - 1]!, p[i]!);
      if (d >= left) {
        const f = d > 0 ? left / d : 0;
        kept.push([p[i - 1]![0]! + (p[i]![0]! - p[i - 1]![0]!) * f, p[i - 1]![1]! + (p[i]![1]! - p[i - 1]![1]!) * f]);
        left = 0;
        break;
      }
      kept.push(p[i]!);
      left -= d;
    }
    if (kept.length >= 2) out.push(kept);
  }
  return lines(out.map((p) => p.map((c) => [c[0]!, c[1]!] as [number, number])));
}
