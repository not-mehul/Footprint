// ============================================================
// Map files side-loaded from the phone (style.md's "pick, don't type",
// the plan's §5.3): PMTiles and MBTiles archives of vector, raster or
// terrain tiles. In the browser a PMTiles file is kept as a blob in
// IndexedDB and read in slices; on Android the plugin keeps the file
// and reads bytes (PMTiles) or tiles (MBTiles, SQLite) for the page.
// ============================================================

import { PMTiles, TileType, type Header, type RangeResponse, type Source } from 'pmtiles';
import { tileDb } from '../db/database';
import type { MapPack } from '../domain/model';
import { Footprint } from '../platform/native';

/** Reads byte ranges of a blob. */
class BlobSource implements Source {
  constructor(
    private readonly blob: Blob,
    private readonly key: string,
  ) {}
  getKey() {
    return this.key;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    return { data: await this.blob.slice(offset, offset + length).arrayBuffer() };
  }
}

/** Reads byte ranges of a file the Android plugin keeps. */
class NativeSource implements Source {
  constructor(private readonly id: string) {}
  getKey() {
    return this.id;
  }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const { data } = await Footprint.mapPackRead({ id: this.id, offset, length });
    return { data: base64ToBuffer(data) };
  }
}

export function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

interface Reader {
  tile(z: number, x: number, y: number): Promise<ArrayBuffer | null>;
}

const readers = new Map<string, Promise<Reader | null>>();
let enabled: MapPack[] = [];

function openReader(pack: MapPack): Promise<Reader | null> {
  let r = readers.get(pack.id);
  if (!r) {
    r = (async (): Promise<Reader | null> => {
      if (pack.format === 'mbtiles') {
        if (pack.storage !== 'native') return null;
        return {
          async tile(z, x, y) {
            const { data } = await Footprint.mapPackTile({ id: pack.id, z, x, y });
            return data ? gunzipIfNeeded(base64ToBuffer(data)) : null;
          },
        };
      }
      let source: Source;
      if (pack.storage === 'native') source = new NativeSource(pack.id);
      else {
        const row = await tileDb().packBlobs.get(pack.id);
        if (!row) return null;
        source = new BlobSource(row.blob, pack.id);
      }
      const archive = new PMTiles(source);
      return {
        async tile(z, x, y) {
          const res = await archive.getZxy(z, x, y);
          return res?.data ?? null;
        },
      };
    })().catch(() => null);
    readers.set(pack.id, r);
  }
  return r;
}

/** The packs the map should read, in the order to try them. */
export function setEnabledPacks(packs: readonly MapPack[]): void {
  enabled = packs.filter((p) => p.enabled);
  for (const id of readers.keys()) if (!enabled.some((p) => p.id === id)) readers.delete(id);
}

export const enabledPacks = () => enabled;

const covers = (p: MapPack, z: number) => z >= p.minZoom && z <= p.maxZoom;

/** A tile from a side-loaded file, for an `fp://` path, or null to look elsewhere. */
export async function packTile(path: string): Promise<ArrayBuffer | null> {
  const parts = path.split('/');
  const [kind] = parts;
  let pack: MapPack | undefined;
  let zxy: number[];
  if (kind === 'pack') {
    pack = enabled.find((p) => p.id === parts[1]);
    zxy = parts.slice(2).map(Number);
  } else if (kind === 'omt' || kind === 'dem') {
    zxy = parts.slice(1).map(Number);
    const want = kind === 'omt' ? 'vector' : 'terrain';
    pack = enabled.find((p) => p.kind === want && covers(p, zxy[0]!) && (kind === 'omt' || (p.encoding ?? 'terrarium') === 'terrarium'));
  } else return null;
  if (!pack || zxy.length !== 3 || zxy.some((n) => !Number.isInteger(n))) return null;
  const reader = await openReader(pack);
  if (!reader) return null;
  try {
    const data = await reader.tile(zxy[0]!, zxy[1]!, zxy[2]!);
    // A vector pack answers for its area only; outside it, the cache and network do.
    return data && data.byteLength ? data : null;
  } catch {
    return null;
  }
}

/** What a PMTiles header says the file holds. */
export async function describePmtiles(source: Source): Promise<Pick<MapPack, 'kind' | 'encoding' | 'bounds' | 'minZoom' | 'maxZoom' | 'tileSize'>> {
  const archive = new PMTiles(source);
  const header: Header = await archive.getHeader();
  const meta = ((await archive.getMetadata().catch(() => ({}))) ?? {}) as Record<string, unknown>;
  const words = JSON.stringify(meta).toLowerCase();
  let kind: MapPack['kind'] = header.tileType === TileType.Mvt ? 'vector' : 'raster';
  let encoding: MapPack['encoding'];
  if (kind === 'raster' && /terrarium|terrain|elevation|\bdem\b/.test(words)) {
    kind = 'terrain';
    encoding = /terrarium/.test(words) ? 'terrarium' : 'mapbox';
  }
  if (kind === 'vector' && !/transportation|water_name|landcover/.test(words)) {
    throw new PackError('schema');
  }
  return {
    kind,
    encoding,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
    tileSize: typeof meta.tileSize === 'number' ? meta.tileSize : 256,
  };
}

export class PackError extends Error {}

export const blobSource = (blob: Blob, key: string) => new BlobSource(blob, key);
export const nativeSource = (id: string) => new NativeSource(id);
