// ============================================================
// Snap-to-trail for the planner. Offline first: the paths and tracks in
// the map's own z14 tiles (cached, downloaded or from a map file) are
// made into a network and searched (domain/router.ts). Only with
// "Online routing" switched on in Settings, and only when the phone is
// online, is brouter.de asked instead, sending the two points and
// nothing else.
// ============================================================

import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { boundsOf, distance, type Bounds } from '../domain/geo';
import type { Coord } from '../domain/model';
import { geometricCues, type GuideCues } from '../domain/navigation';
import { junctionCues } from '../domain/junctions';
import { buildGraph, clipLine, routeBetween, wayCost, wayKind, type Graph, type WayLine } from '../domain/router';
import { tileRange, tilesAlongRoute } from '../domain/tiles';
import { getResource, online, VECTOR_MAX_ZOOM } from './tilecache';

/** The most tiles one leg reads (about 12 km square at mid latitudes). */
const MAX_TILES = 36;
const BROUTER = 'https://brouter.de/brouter';

export type LegResult = { coordinates: Coord[]; via: 'offline' | 'online' } | { coordinates: null; reason: 'no-trail' | 'too-far' | 'no-map' };

const decoded = new Map<string, WayLine[]>();

async function tileWays(x: number, y: number, signal?: AbortSignal): Promise<WayLine[] | null> {
  const z = VECTOR_MAX_ZOOM;
  const key = `${z}/${x}/${y}`;
  const held = decoded.get(key);
  if (held) return held;
  const data = await getResource(`omt/${key}`, { signal });
  if (!data || data.byteLength === 0) return null;
  const ways: WayLine[] = [];
  try {
    const tile = new VectorTile(new PbfReader(new Uint8Array(data)));
    const layer = tile.layers.transportation;
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue;
      const cost = wayCost(f.properties.class, f.properties.subclass);
      if (cost === null) continue;
      const kind = wayKind(f.properties.class);
      const surface = f.properties.surface;
      const paved = surface === 'paved' ? true : surface === 'unpaved' ? false : undefined;
      // Cut at the tile's own edge, not its buffer, so a way crossing into
      // the next tile ends where that tile's piece begins and the two join.
      for (const ring of f.loadGeometry()) {
        for (const part of clipLine(ring.map((pt) => [pt.x, pt.y] as [number, number]), f.extent)) {
          if (part.length >= 2) ways.push({ coords: part.map(([px, py]) => toLonLat(x, y, z, px / f.extent, py / f.extent)), cost, kind, ...(paved === undefined ? {} : { paved }) });
        }
      }
    }
  } catch {
    return null;
  }
  decoded.set(key, ways);
  // A small memory: the planner works in one place at a time.
  if (decoded.size > 400) decoded.delete(decoded.keys().next().value!);
  return ways;
}

/** A point in a tile (0..1 across and down) as [lon, lat]. */
function toLonLat(x: number, y: number, z: number, fx: number, fy: number): [number, number] {
  const n = 2 ** z;
  const lon = ((x + fx) / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + fy)) / n))) * 180) / Math.PI;
  return [lon, lat];
}

/** A long leg is searched in a corridor of tiles along it, up to this many (about 50 km). */
const MAX_CORRIDOR_TILES = 300;

/**
 * The trail between two points, offline from the map's tiles, or from
 * BRouter when allowed. A short leg searches the box around its ends; a
 * long one, a corridor along the straight line between them, wide enough
 * for a path to wander; and one too long even for that goes to BRouter if
 * online trail-finding is on.
 */
export async function trailLeg(from: [number, number], to: [number, number], opts: { onlineRouting: boolean; signal?: AbortSignal }): Promise<LegResult> {
  if (opts.onlineRouting && online()) {
    const routed = await brouter(from, to, opts.signal).catch(() => null);
    if (routed) return { coordinates: routed, via: 'online' };
  }
  const span = distance(from[1], from[0], to[1], to[0]);
  const margin = Math.max(0.004, (span / 111_000) * 0.35);
  const b = boundsOf([from, to])!;
  const area: Bounds = [b[0] - margin, b[1] - margin, b[2] + margin, b[3] + margin];
  const r = tileRange(area, VECTOR_MAX_ZOOM);
  const count = (r.maxX - r.minX + 1) * (r.maxY - r.minY + 1);
  let tiles: { x: number; y: number }[] = [];
  if (count <= MAX_TILES) {
    for (let x = r.minX; x <= r.maxX; x++) for (let y = r.minY; y <= r.maxY; y++) tiles.push({ x, y });
  } else {
    tiles = tilesAlongRoute([from, to], Math.max(2000, span * 0.2), VECTOR_MAX_ZOOM, VECTOR_MAX_ZOOM);
    if (tiles.length > MAX_CORRIDOR_TILES) return { coordinates: null, reason: 'too-far' };
  }
  const lines: WayLine[] = [];
  let found = 0;
  await Promise.all(
    tiles.map((t) =>
      tileWays(t.x, t.y, opts.signal).then((ways) => {
        if (!ways) return;
        found++;
        for (const w of ways) lines.push(w);
      }),
    ),
  );
  if (!found) return { coordinates: null, reason: 'no-map' };
  const path = routeBetween(buildGraph(lines), from, to);
  return path ? { coordinates: path, via: 'offline' } : { coordinates: null, reason: 'no-trail' };
}

async function brouter(from: [number, number], to: [number, number], signal?: AbortSignal): Promise<Coord[] | null> {
  const url = `${BROUTER}?lonlats=${from[0].toFixed(6)},${from[1].toFixed(6)}|${to[0].toFixed(6)},${to[1].toFixed(6)}&profile=hiking-mountain&alternativeidx=0&format=geojson`;
  const timeout = AbortSignal.timeout(12_000);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) return null;
  const json = (await res.json()) as { features?: { geometry?: { type: string; coordinates: number[][] } }[] };
  const geom = json.features?.[0]?.geometry;
  if (geom?.type !== 'LineString' || geom.coordinates.length < 2) return null;
  return geom.coordinates.map((c) => (Number.isFinite(c[2]) ? [c[0]!, c[1]!, c[2]!] : [c[0]!, c[1]!]));
}

/** The most tiles read for a route's network (a route of 60 km or so). */
const MAX_ROUTE_TILES = 400;

/**
 * The trail network along a route, from the z14 tiles on the phone (or
 * fetched, when online and allowed to keep them). Null when none of its
 * tiles are to hand.
 */
export async function routeNetwork(coords: readonly Coord[], signal?: AbortSignal): Promise<Graph | null> {
  const lines = await routeWays(coords, signal);
  return lines ? buildGraph(lines) : null;
}

/** The ways along a route, from the same tiles. Null when none are to hand. */
export async function routeWays(coords: readonly Coord[], signal?: AbortSignal): Promise<WayLine[] | null> {
  const tiles = tilesAlongRoute(coords, 100, VECTOR_MAX_ZOOM, VECTOR_MAX_ZOOM).slice(0, MAX_ROUTE_TILES);
  const lines: WayLine[] = [];
  let found = 0;
  await Promise.all(
    tiles.map(async (t) => {
      const ways = await tileWays(t.x, t.y, signal).catch(() => null);
      if (!ways) return;
      found++;
      for (const w of ways) lines.push(w);
    }),
  );
  return found ? lines : null;
}

/** Where to call turns along a route: at its junctions when the map is on the phone, else at its bends. */
export async function guideCues(coords: readonly Coord[], signal?: AbortSignal): Promise<{ cues: GuideCues; junctions: boolean }> {
  const graph = await routeNetwork(coords, signal).catch(() => null);
  return graph ? { cues: junctionCues(coords, graph), junctions: true } : { cues: geometricCues(coords), junctions: false };
}
