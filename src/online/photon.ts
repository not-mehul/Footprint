// Place search online, through Photon (photon.komoot.io), an OpenStreetMap
// geocoder. Sent: the words typed, and nothing about where you are.

import { getJson } from './net';

export interface FoundPlace {
  name: string;
  /** "Highland, Scotland, United Kingdom" */
  where: string;
  lat: number;
  lon: number;
  /** [west, south, east, north], when the place is an area. */
  extent: [number, number, number, number] | null;
  kind: string;
}

const PHOTON = 'https://photon.komoot.io/api/';

export function parsePhoton(json: unknown): FoundPlace[] {
  const features = (json as { features?: unknown[] })?.features;
  if (!Array.isArray(features)) return [];
  return features.flatMap((f) => {
    const g = (f as { geometry?: { type?: string; coordinates?: number[] } }).geometry;
    const p = (f as { properties?: Record<string, unknown> }).properties ?? {};
    if (g?.type !== 'Point' || !g.coordinates || typeof p.name !== 'string') return [];
    const where = [p.city, p.county, p.state, p.country].filter((v): v is string => typeof v === 'string' && v !== p.name);
    const e = p.extent as number[] | undefined;
    // Photon's extent is [west, north, east, south].
    const extent: FoundPlace['extent'] = Array.isArray(e) && e.length === 4 ? [e[0]!, e[3]!, e[2]!, e[1]!] : null;
    return [{ name: p.name, where: [...new Set(where)].join(', '), lat: g.coordinates[1]!, lon: g.coordinates[0]!, extent, kind: String(p.osm_value ?? p.type ?? '') }];
  });
}

export async function searchPhoton(query: string, signal?: AbortSignal): Promise<FoundPlace[]> {
  return parsePhoton(await getJson(`${PHOTON}?q=${encodeURIComponent(query)}&limit=8&lang=en`, { signal }));
}
