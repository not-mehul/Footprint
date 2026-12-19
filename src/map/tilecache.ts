// ============================================================
// Every map resource the map asks for goes through one protocol,
// `fp://`, and so through here: a side-loaded map file first, then the
// tiles kept on the phone, then the network, keeping what it fetched.
// With the radio off the map draws from what is kept; a tile nobody
// kept is drawn blank rather than failing the map.
//
//   fp://omt/{z}/{x}/{y}        OpenMapTiles vector tiles (OpenFreeMap)
//   fp://dem/{z}/{x}/{y}        Terrarium elevation tiles (Mapzen, on AWS)
//   fp://sat/{z}/{x}/{y}        Sentinel-2 cloudless imagery (EOX)
//   fp://glyphs/{stack}/{range} Label fonts (OpenFreeMap)
//   fp://pack/{id}/{z}/{x}/{y}  A side-loaded raster or terrain file
// ============================================================

import { tileDb, type TileRow } from '../db/database';
import { packTile } from './packs';

export const PROTOCOL = 'fp';
const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/**
 * EOX's Sentinel-2 cloudless mosaic: free to use with its credit (CC BY-NC-SA
 * 4.0 for the 2024 layer). The tile service puts y before x.
 */
const SAT_URL = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg';
export const SAT_ATTRIBUTION = 'Sentinel-2 cloudless 2024 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024)';
/** About 10 m a pixel at the equator: the imagery's own resolution. */
export const SAT_MAX_ZOOM = 14;
const GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{stack}/{range}.pbf';
/** OpenMapTiles stops at 14; the map overzooms past it. */
export const VECTOR_MAX_ZOOM = 14;
/** ~10 m a pixel at 46°: plenty for contours and a planner's climb. */
export const DEM_MAX_ZOOM = 12;
export const FONTS = ['Noto Sans Regular', 'Noto Sans Italic', 'Noto Sans Bold'] as const;

export interface CachePolicy {
  /** Keep what browsing fetched. */
  autoCache: boolean;
  /** Never touch the network (tests, and the browser build under e2e). */
  offline: boolean;
}

const policy: CachePolicy = { autoCache: true, offline: false };
export function setCachePolicy(next: Partial<CachePolicy>): void {
  Object.assign(policy, next);
}

/** What the last few requests did, for "Offline: drawing from 12 MB kept on the phone". */
export const cacheStats = { hits: 0, fetched: 0, missing: 0 };

let tileTemplate: Promise<string | null> | null = null;

/** OpenFreeMap's tiles move to a new dated path with each planet build; the TileJSON says where. */
async function vectorTemplate(): Promise<string | null> {
  tileTemplate ??= (async () => {
    const key = 'tilejson/omt';
    const kept = await tileDb().tiles.get(key);
    const read = (buf: ArrayBuffer) => {
      const tj = JSON.parse(new TextDecoder().decode(buf)) as { tiles?: string[] };
      return tj.tiles?.[0] ?? null;
    };
    // A fresh TileJSON once a week when online; otherwise whatever was kept.
    if (kept && (Date.now() - kept.fetchedAt < 7 * 86_400_000 || !online())) return read(kept.data);
    const buf = await fetchNetwork(TILEJSON_URL).catch(() => null);
    if (buf) {
      await store(key, buf, []);
      return read(buf);
    }
    return kept ? read(kept.data) : null;
  })();
  const t = await tileTemplate;
  if (!t) tileTemplate = null;
  return t;
}

export const online = () => !policy.offline && (globalThis.navigator?.onLine ?? true);

async function fetchNetwork(url: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
  if (!online()) return null;
  const res = await fetch(url, { signal });
  if (res.status === 404 || res.status === 204) return new ArrayBuffer(0);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

async function store(key: string, data: ArrayBuffer, regions: string[]): Promise<void> {
  const t = tileDb();
  await t.transaction('rw', t.tiles, async () => {
    const old = await t.tiles.get(key);
    const merged = [...new Set([...(old?.regions ?? []), ...regions])];
    await t.tiles.put({ key, data, bytes: data.byteLength, fetchedAt: Date.now(), regions: merged } satisfies TileRow);
  });
}

/** The cache key and upstream URL of a resource path ("omt/14/8529/5765"). */
export async function upstream(path: string): Promise<{ key: string; url: string | null } | null> {
  const [kind, ...rest] = path.split('/');
  if (kind === 'omt' && rest.length === 3) {
    const t = await vectorTemplate();
    return { key: path, url: t ? t.replace('{z}', rest[0]!).replace('{x}', rest[1]!).replace('{y}', rest[2]!) : null };
  }
  if (kind === 'dem' && rest.length === 3) {
    return { key: path, url: DEM_URL.replace('{z}', rest[0]!).replace('{x}', rest[1]!).replace('{y}', rest[2]!) };
  }
  if (kind === 'sat' && rest.length === 3) {
    return { key: path, url: SAT_URL.replace('{z}', rest[0]!).replace('{x}', rest[1]!).replace('{y}', rest[2]!) };
  }
  if (kind === 'glyphs' && rest.length === 2) {
    const stack = decodeURIComponent(rest[0]!);
    return { key: `glyphs/${stack}/${rest[1]}`, url: GLYPHS_URL.replace('{stack}', encodeURIComponent(stack)).replace('{range}', rest[1]!) };
  }
  return null;
}

/**
 * A resource by path: from a map file, then the phone, then the network.
 * `regions` pins it to downloaded areas; `keep` stores what the network
 * gave even if auto-cache is off (a download). Null when there is none.
 */
export async function getResource(path: string, opts: { signal?: AbortSignal; regions?: string[]; keep?: boolean; refresh?: boolean } = {}): Promise<ArrayBuffer | null> {
  const fromPack = await packTile(path);
  if (fromPack) return fromPack;
  const src = await upstream(path);
  if (!src) return null;
  const kept = opts.refresh ? undefined : await tileDb().tiles.get(src.key);
  if (kept) {
    cacheStats.hits++;
    if (opts.regions?.length && !opts.regions.every((r) => kept.regions.includes(r))) await store(src.key, kept.data, opts.regions);
    return kept.data;
  }
  if (!src.url) {
    cacheStats.missing++;
    return null;
  }
  const data = await fetchNetwork(src.url, opts.signal).catch((err: unknown) => {
    if ((err as Error)?.name === 'AbortError') throw err;
    return null;
  });
  if (!data) {
    cacheStats.missing++;
    return null;
  }
  cacheStats.fetched++;
  if (opts.keep || policy.autoCache || opts.regions?.length) await store(src.key, data, opts.regions ?? []).catch(() => undefined);
  return data;
}

/** Whether a resource is already on the phone (for resuming a download). */
export async function isKept(path: string): Promise<boolean> {
  const src = await upstream(path);
  return !!src && (await tileDb().tiles.where('key').equals(src.key).count()) > 0;
}

/** Bytes kept, split into what downloads pinned and what browsing left. */
export async function cacheUsage(): Promise<{ pinned: number; browsed: number; count: number }> {
  let pinned = 0;
  let browsed = 0;
  let count = 0;
  await tileDb().tiles.each((row) => {
    count++;
    if (row.regions.length) pinned += row.bytes;
    else browsed += row.bytes;
  });
  return { pinned, browsed, count };
}

/** Clears what browsing kept; downloaded areas stay. */
export async function clearBrowsedTiles(): Promise<number> {
  const t = tileDb();
  const keys: string[] = [];
  await t.tiles.each((row) => {
    if (!row.regions.length && !row.key.startsWith('tilejson/')) keys.push(row.key);
  });
  await t.tiles.bulkDelete(keys);
  return keys.length;
}

/** Drops tiles no area needs once browsing has kept more than `maxBytes`, oldest first. */
export async function trimBrowsedTiles(maxBytes = 300 * 1024 * 1024): Promise<void> {
  const t = tileDb();
  const rows: { key: string; bytes: number; fetchedAt: number }[] = [];
  let total = 0;
  await t.tiles.each((row) => {
    if (row.regions.length || row.key.startsWith('tilejson/') || row.key.startsWith('glyphs/')) return;
    rows.push({ key: row.key, bytes: row.bytes, fetchedAt: row.fetchedAt });
    total += row.bytes;
  });
  if (total <= maxBytes) return;
  rows.sort((a, b) => a.fetchedAt - b.fetchedAt);
  const drop: string[] = [];
  for (const r of rows) {
    if (total <= maxBytes * 0.8) break;
    drop.push(r.key);
    total -= r.bytes;
  }
  await t.tiles.bulkDelete(drop);
}

/** The handler MapLibre calls for `fp://` URLs. */
export async function protocolHandler(params: { url: string }, abort: AbortController): Promise<{ data: ArrayBuffer }> {
  const path = params.url.replace(/^fp:\/\//, '').split('?')[0]!;
  const data = await getResource(path, { signal: abort.signal });
  if (data) return { data };
  // Nothing anywhere. A blank vector tile draws nothing; a missing
  // terrain tile or font is an error MapLibre already copes with.
  if (path.startsWith('omt/') || path.startsWith('sat/')) return { data: new ArrayBuffer(0) };
  throw new Error(`Not available offline: ${path}`);
}
