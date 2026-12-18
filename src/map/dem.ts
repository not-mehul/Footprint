// ============================================================
// Elevation from the terrain tiles: contour lines drawn on the phone
// (maplibre-contour), and heights at points for the planner's climb.
// Both read terrain tiles through the tile cache, so with an area
// downloaded they work with the radio off.
// ============================================================

import mlcontour from 'maplibre-contour';
import { DEM_MAX_ZOOM, getResource } from './tilecache';
import { latToTileY, lonToTileX } from '../domain/tiles';

const DEM_PATTERN = 'fp://dem/{z}/{x}/{y}';

let source: InstanceType<typeof mlcontour.DemSource> | null = null;

/** The contour generator, wired to the tile cache. */
export function demSource() {
  if (source) return source;
  source = new mlcontour.DemSource({ url: DEM_PATTERN, encoding: 'terrarium', maxzoom: DEM_MAX_ZOOM, worker: false, cacheSize: 100, timeoutMs: 20_000 });
  // The library fetches tiles itself; this manager fetches them through the cache instead.
  source.manager = new mlcontour.LocalDemManager({
    demUrlPattern: DEM_PATTERN,
    cacheSize: 100,
    encoding: 'terrarium',
    maxzoom: DEM_MAX_ZOOM,
    timeoutMs: 20_000,
    getTile: async (url: string, abort: AbortController) => {
      const data = await getResource(url.replace(/^fp:\/\//, ''), { signal: abort.signal });
      if (!data || !data.byteLength) throw Object.assign(new Error('No terrain here'), { status: 404 });
      return { data: new Blob([data], { type: 'image/png' }) };
    },
  } as ConstructorParameters<typeof mlcontour.LocalDemManager>[0]);
  return source;
}

let registered = false;
/** Registers the contour protocol with MapLibre, once. */
export function registerDem(maplibre: { addProtocol: (id: string, fn: never) => void }): void {
  if (registered) return;
  registered = true;
  demSource().setupMaplibre(maplibre as never);
}

/** Contour spacing by zoom: [minor, major], in the units the lines are labelled in. */
export function contourThresholds(imperial: boolean): Record<number, [number, number]> {
  return imperial
    ? { 10: [500, 2000], 11: [200, 1000], 12: [100, 500], 13: [80, 400], 14: [40, 200], 15: [20, 100] }
    : { 10: [200, 1000], 11: [100, 500], 12: [50, 250], 13: [25, 100], 14: [20, 100], 15: [10, 50] };
}

// ---------- heights at points ----------

type Decoded = { width: number; height: number; data: Float32Array } | null;
const decoded = new Map<string, Promise<Decoded>>();

async function decodeTile(z: number, x: number, y: number): Promise<Decoded> {
  const key = `${z}/${x}/${y}`;
  let p = decoded.get(key);
  if (!p) {
    p = (async () => {
      const buf = await getResource(`dem/${key}`).catch(() => null);
      if (!buf || !buf.byteLength) return null;
      const bitmap = await createImageBitmap(new Blob([buf], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      const px = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const data = new Float32Array(bitmap.width * bitmap.height);
      for (let i = 0; i < data.length; i++) data[i] = px[i * 4]! * 256 + px[i * 4 + 1]! + px[i * 4 + 2]! / 256 - 32768;
      return { width: bitmap.width, height: bitmap.height, data };
    })().catch(() => null);
    decoded.set(key, p);
    if (decoded.size > 64) decoded.delete(decoded.keys().next().value!);
  }
  return p;
}

/** Height in metres at a point, from the terrain tiles, or null where there are none. */
export async function elevationAt(lon: number, lat: number, z = DEM_MAX_ZOOM): Promise<number | null> {
  const n = 2 ** z;
  const fx = ((lon + 180) / 360) * n;
  const latR = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  const x = lonToTileX(lon, z);
  const y = latToTileY(lat, z);
  const tile = await decodeTile(z, x, y);
  if (!tile) return null;
  const px = Math.min(tile.width - 1, Math.max(0, Math.floor((fx - x) * tile.width)));
  const py = Math.min(tile.height - 1, Math.max(0, Math.floor((fy - y) * tile.height)));
  const v = tile.data[py * tile.width + px]!;
  return Number.isFinite(v) && v > -500 ? Math.round(v * 10) / 10 : null;
}

/** Heights for many points, in order. */
export async function elevations(coords: readonly [number, number][]): Promise<(number | null)[]> {
  return Promise.all(coords.map(([lon, lat]) => elevationAt(lon, lat)));
}
