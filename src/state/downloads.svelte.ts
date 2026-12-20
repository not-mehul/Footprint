// ============================================================
// Offline map downloads: an area drawn on the map, or a corridor along a
// route. Every tile is pinned to its area, so clearing the browsing
// cache never takes it, and deleting the area lets go of only the
// tiles no other area needs. A download stopped half-way (the app
// closed, the signal lost) picks up where it left off.
// ============================================================

import { getRoute, putRegion } from '../db/store';
import type { Bounds } from '../domain/geo';
import type { Coord, MapRegion } from '../domain/model';
import { countTiles, ESTIMATED_TILE_BYTES, tilesAlongRoute, tilesInBounds, type TileId } from '../domain/tiles';
import { DEM_MAX_ZOOM, FONTS, getResource, isKept, online, SAT_MAX_ZOOM, VECTOR_MAX_ZOOM } from '../map/tilecache';
import { play } from 'dusk-dawn/expressive';
import { app } from './app.svelte';
import { cheer } from './delight';
import { ui } from './ui.svelte';

/** Zooms kept for an area: overview to street level. */
export const AREA_MIN_ZOOM = 8;
/** Either side of a route's line. */
export const CORRIDOR_M = 1500;
/** Terrain tiles are a quarter the count, and contours and climb need them. */
const DEM_MIN_ZOOM = 8;
/** Latin, Latin extended and punctuation: enough for most trail names. */
const GLYPH_RANGES = ['0-255', '256-511', '512-767', '7680-7935', '8192-8447'];
const PARALLEL = 6;

/** Every path an area needs, map tiles then terrain then fonts. */
export function areaPaths(bounds: Bounds, maxZoom = VECTOR_MAX_ZOOM, satellite = false): string[] {
  const paths: string[] = [];
  for (const t of tilesInBounds(bounds, AREA_MIN_ZOOM, maxZoom)) paths.push(`omt/${t.z}/${t.x}/${t.y}`);
  for (const t of tilesInBounds(bounds, DEM_MIN_ZOOM, Math.min(DEM_MAX_ZOOM, maxZoom))) paths.push(`dem/${t.z}/${t.x}/${t.y}`);
  if (satellite) for (const t of tilesInBounds(bounds, AREA_MIN_ZOOM, Math.min(SAT_MAX_ZOOM, maxZoom))) paths.push(`sat/${t.z}/${t.x}/${t.y}`);
  return [...paths, ...glyphPaths()];
}

export function corridorPaths(coords: readonly Coord[], satellite = false): string[] {
  const omt = tilesAlongRoute(coords, CORRIDOR_M, AREA_MIN_ZOOM, VECTOR_MAX_ZOOM);
  const dem = tilesAlongRoute(coords, CORRIDOR_M, DEM_MIN_ZOOM, DEM_MAX_ZOOM);
  const p = (kind: string, t: TileId) => `${kind}/${t.z}/${t.x}/${t.y}`;
  const sat = satellite ? tilesAlongRoute(coords, CORRIDOR_M, AREA_MIN_ZOOM, SAT_MAX_ZOOM).map((t) => p('sat', t)) : [];
  return [...omt.map((t) => p('omt', t)), ...dem.map((t) => p('dem', t)), ...sat, ...glyphPaths()];
}

const glyphPaths = () => FONTS.flatMap((f) => GLYPH_RANGES.map((r) => `glyphs/${encodeURIComponent(f)}/${r}`));

/** Roughly how many tiles and bytes an area is, before it starts. */
export function estimateArea(bounds: Bounds, satellite = false): { tiles: number; bytes: number } {
  const tiles = countTiles(bounds, AREA_MIN_ZOOM, VECTOR_MAX_ZOOM) + countTiles(bounds, DEM_MIN_ZOOM, DEM_MAX_ZOOM) + (satellite ? countTiles(bounds, AREA_MIN_ZOOM, SAT_MAX_ZOOM) : 0);
  return { tiles, bytes: tiles * ESTIMATED_TILE_BYTES };
}

export interface DownloadJob {
  regionId: string;
  done: number;
  total: number;
  failed: number;
  bytes: number;
  state: 'running' | 'stopped' | 'offline';
}

class Downloads {
  jobs = $state.raw<Record<string, DownloadJob>>({});
  private controllers = new Map<string, AbortController>();

  job(id: string): DownloadJob | null {
    return this.jobs[id] ?? null;
  }

  private patch(id: string, p: Partial<DownloadJob>) {
    const old = this.jobs[id];
    if (old) this.jobs = { ...this.jobs, [id]: { ...old, ...p } };
  }

  /** The paths a stored area needs, worked out again from its bounds or route. */
  async pathsFor(region: MapRegion): Promise<string[]> {
    if (region.routeId) {
      const route = await getRoute(region.routeId);
      if (route) return corridorPaths(route.coordinates, region.satellite);
    }
    return areaPaths(region.bounds, region.maxZoom, region.satellite);
  }

  /** Starts (or resumes) an area's download. */
  async run(region: MapRegion): Promise<void> {
    if (this.controllers.has(region.id)) return;
    const paths = await this.pathsFor(region);
    const abort = new AbortController();
    this.controllers.set(region.id, abort);
    this.jobs = { ...this.jobs, [region.id]: { regionId: region.id, done: 0, total: paths.length, failed: 0, bytes: 0, state: online() ? 'running' : 'offline' } };
    let next = 0;
    let bytes = 0;
    let failed = 0;
    let done = 0;
    let lastSave = Date.now();
    const save = async () => {
      const remaining = paths.length - done + failed;
      await putRegion({ ...region, tileCount: paths.length, bytes, remaining });
    };
    const worker = async () => {
      while (next < paths.length && !abort.signal.aborted) {
        const path = paths[next++]!;
        try {
          const data = await getResource(path, { signal: abort.signal, regions: [region.id], keep: true });
          if (data) bytes += data.byteLength;
          else if (!(await isKept(path))) failed++;
        } catch {
          if (abort.signal.aborted) return;
          failed++;
        }
        done++;
        if (done % 20 === 0) this.patch(region.id, { done, failed, bytes, state: online() ? 'running' : 'offline' });
        if (Date.now() - lastSave > 3000) {
          lastSave = Date.now();
          await save();
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    this.controllers.delete(region.id);
    await save();
    if (abort.signal.aborted) this.patch(region.id, { done, failed, bytes, state: 'stopped' });
    else this.jobs = Object.fromEntries(Object.entries(this.jobs).filter(([id]) => id !== region.id));
    await app.refresh();
    if (!abort.signal.aborted && failed === 0) landed(region.id, app.regions.length === 1);
  }

  stop(id: string): void {
    this.controllers.get(id)?.abort();
  }

  stopAll(): void {
    for (const c of this.controllers.values()) c.abort();
  }

  running(id: string): boolean {
    return this.controllers.has(id);
  }
}

export const downloads = new Downloads();

/** Makes an area to download from bounds, or from a route's corridor. */
export function newRegion(input: { id: string; name: string; bounds: Bounds; routeId?: string | null; coords?: readonly Coord[]; satellite?: boolean }): MapRegion {
  const sat = input.satellite ?? false;
  const tiles = input.coords ? corridorPaths(input.coords, sat).length : estimateArea(input.bounds, sat).tiles + 15;
  return {
    id: input.id,
    name: input.name,
    bounds: input.bounds,
    minZoom: AREA_MIN_ZOOM,
    maxZoom: VECTOR_MAX_ZOOM,
    tileCount: tiles,
    bytes: 0,
    remaining: tiles,
    routeId: input.routeId ?? null,
    ...(sat ? { satellite: true } : {}),
    createdAt: Date.now(),
  };
}

/** A map area all downloaded: its row pops; the very first one gets a burst and says why. */
function landed(id: string, first: boolean): void {
  const row = document.querySelector(`.region-row[data-id="${CSS.escape(id)}"]`);
  play(row, 'pop');
  if (!first) return;
  cheer(row);
  ui.notify('Your first map for no signal. It works with the phone in airplane mode.', 'celebrate');
}
