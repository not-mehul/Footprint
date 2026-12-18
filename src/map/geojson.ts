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
