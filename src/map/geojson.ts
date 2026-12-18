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
