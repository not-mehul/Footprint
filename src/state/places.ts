// ============================================================
// Offline place search, from the GeoNames gazetteer dusk-dawn ships
// (CC BY 4.0): mountains, parks, lakes, islands and regions, and towns
// of 3,000 people or more. Read the first time a search is typed, on the
// phone, with nothing sent anywhere.
// ============================================================

import { parsePlacesInSlices, type Gazetteer, type WorldPlace } from 'dusk-dawn/places';
import { distance } from '../domain/geo';

let loading: Promise<Gazetteer[]> | null = null;

function load(): Promise<Gazetteer[]> {
  loading ??= Promise.all(
    ['places/outdoors.txt', 'places/towns.txt'].map(async (file) => {
      const res = await fetch(`${import.meta.env.BASE_URL}${file}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return parsePlacesInSlices(await res.text());
    }),
  ).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

/** Starts reading the gazetteer, so the first search answers sooner. */
export function warmPlaces(): void {
  void load().catch(() => undefined);
}

export interface OfflinePlace {
  name: string;
  where: string;
  lat: number;
  lon: number;
  kind: WorldPlace['kind'];
}

/**
 * Places by name: the best known first, but those within a few hundred km of
 * `near` (the map's middle) ahead of famous ones far away.
 */
export async function searchPlaces(query: string, limit = 8, near: [number, number] | null = null): Promise<OfflinePlace[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const books = await load();
  const found = books.flatMap((g) => g.search(q, { limit: limit * 3 }));
  const score = (p: WorldPlace) => p.rank + (near ? Math.max(0, 16 - distance(near[1], near[0], p.latitude, p.longitude) / 25_000) : 0);
  found.sort((a, b) => score(b) - score(a));
  return found.slice(0, limit).map((p) => ({
    name: p.name,
    where: [p.city, p.region, p.countryName].filter((v) => v && v !== p.name).join(', '),
    lat: p.latitude,
    lon: p.longitude,
    kind: p.kind,
  }));
}
