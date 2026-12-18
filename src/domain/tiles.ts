// ============================================================
// Web Mercator tile arithmetic for the offline maps: which tiles cover
// an area or a corridor along a route, and how many that is, so a
// download can be sized before it starts.
// ============================================================

import { type Bounds, destination, resample } from './geo';
import type { Coord } from './model';

export interface TileId {
  z: number;
  x: number;
  y: number;
}

const MAX_LAT = 85.05112878;

export function lonToTileX(lon: number, z: number): number {
  return Math.floor(((lon + 180) / 360) * 2 ** z);
}

export function latToTileY(lat: number, z: number): number {
  const l = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * (Math.PI / 180);
  return Math.floor(((1 - Math.log(Math.tan(l) + 1 / Math.cos(l)) / Math.PI) / 2) * 2 ** z);
}

export function tileBounds({ z, x, y }: TileId): Bounds {
  const n = 2 ** z;
  const lon = (xx: number) => (xx / n) * 360 - 180;
  const lat = (yy: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * yy) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

const clampTile = (v: number, z: number) => Math.max(0, Math.min(2 ** z - 1, v));

/** The tile range covering bounds at a zoom. */
export function tileRange(b: Bounds, z: number) {
  return {
    minX: clampTile(lonToTileX(b[0], z), z),
    maxX: clampTile(lonToTileX(b[2], z), z),
    minY: clampTile(latToTileY(b[3], z), z),
    maxY: clampTile(latToTileY(b[1], z), z),
  };
}

export function countTiles(b: Bounds, minZoom: number, maxZoom: number): number {
  let n = 0;
  for (let z = minZoom; z <= maxZoom; z++) {
    const r = tileRange(b, z);
    n += (r.maxX - r.minX + 1) * (r.maxY - r.minY + 1);
  }
  return n;
}

export function* tilesInBounds(b: Bounds, minZoom: number, maxZoom: number): Generator<TileId> {
  for (let z = minZoom; z <= maxZoom; z++) {
    const r = tileRange(b, z);
    for (let x = r.minX; x <= r.maxX; x++) for (let y = r.minY; y <= r.maxY; y++) yield { z, x, y };
  }
}

/**
 * The tiles within `bufferM` of a route, at each zoom: a corridor rather
 * than the route's whole bounding box, which for a long diagonal trail
 * is mostly tiles nobody will walk through.
 */
export function tilesAlongRoute(coords: readonly Coord[], bufferM: number, minZoom: number, maxZoom: number): TileId[] {
  const samples = resample(coords, Math.max(25, bufferM / 2));
  const seen = new Set<string>();
  const out: TileId[] = [];
  for (let z = minZoom; z <= maxZoom; z++) {
    for (const [lon, lat] of samples) {
      const [n] = destination(lat, lon, 0, bufferM);
      const [s] = destination(lat, lon, 180, bufferM);
      const [, e] = destination(lat, lon, 90, bufferM);
      const [, w] = destination(lat, lon, 270, bufferM);
      const r = tileRange([w, s, e, n], z);
      for (let x = r.minX; x <= r.maxX; x++)
        for (let y = r.minY; y <= r.maxY; y++) {
          const key = `${z}/${x}/${y}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({ z, x, y });
        }
    }
  }
  return out;
}

/** A rough size for planning: vector tiles average ~40 KB in trail country, terrain ~60 KB. */
export const ESTIMATED_TILE_BYTES = 45_000;
/** Downloads past this many tiles are refused: split the area instead. */
export const MAX_DOWNLOAD_TILES = 60_000;
