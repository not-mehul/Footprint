// ============================================================
// Adding and removing side-loaded map files (PMTiles, MBTiles). In the
// browser a PMTiles file is kept as a blob; on Android the plugin copies
// the picked file into the app's storage and reads it from there.
// ============================================================

import { tileDb } from '../db/database';
import { deletePack, putPack } from '../db/store';
import { newId, type MapPack } from '../domain/model';
import { blobSource, describePmtiles, nativeSource, PackError } from '../map/packs';
import { Footprint, isNative } from '../platform/native';
import { app } from './app.svelte';

export type AddResult = { ok: true; pack: MapPack } | { ok: false; message: string } | null;

const SCHEMA = 'Footprint reads vector maps in the OpenMapTiles schema (as OpenFreeMap, MapTiler and Protomaps’ “planetiler-openmaptiles” builds make). This file uses another, so its roads and trails wouldn’t draw.';
const UNREADABLE = 'That file isn’t a map Footprint can read. It takes .pmtiles and .mbtiles files.';

function packFrom(input: Omit<MapPack, 'id' | 'enabled' | 'createdAt'> & { id?: string }): MapPack {
  return { ...input, id: input.id ?? newId(), enabled: true, createdAt: Date.now() };
}

/** In the browser: a .pmtiles file picked with the file input. */
export async function addPackFile(file: File): Promise<AddResult> {
  if (!/\.pmtiles$/i.test(file.name)) {
    return { ok: false, message: /\.mbtiles$/i.test(file.name) ? 'MBTiles files open in the Android app; in the browser, use a .pmtiles file.' : UNREADABLE };
  }
  const id = newId();
  try {
    const described = await describePmtiles(blobSource(file, id));
    await tileDb().packBlobs.put({ id, blob: file });
    const pack = packFrom({ ...described, id, name: file.name.replace(/\.pmtiles$/i, ''), format: 'pmtiles', bytes: file.size, storage: 'blob' });
    await putPack(pack);
    await app.refresh();
    return { ok: true, pack };
  } catch (err) {
    return { ok: false, message: err instanceof PackError ? SCHEMA : UNREADABLE };
  }
}

/** On Android: the system picker, then the plugin keeps a copy. Null when nothing was picked. */
export async function addPackNative(): Promise<AddResult> {
  const picked = await Footprint.importMapPack();
  if (!picked.id || !picked.format) return null;
  const id = picked.id;
  try {
    let described: Pick<MapPack, 'kind' | 'encoding' | 'bounds' | 'minZoom' | 'maxZoom' | 'tileSize'>;
    if (picked.format === 'pmtiles') described = await describePmtiles(nativeSource(id));
    else described = describeMbtiles(picked.meta ?? {});
    const pack = packFrom({ ...described, id, name: picked.name ?? 'Map file', format: picked.format, bytes: picked.bytes ?? 0, storage: 'native' });
    await putPack(pack);
    await app.refresh();
    return { ok: true, pack };
  } catch (err) {
    await Footprint.deleteMapPack({ id }).catch(() => undefined);
    return { ok: false, message: err instanceof PackError ? SCHEMA : UNREADABLE };
  }
}

/** An MBTiles file's metadata table, as the plugin read it. */
export function describeMbtiles(meta: Record<string, string>): Pick<MapPack, 'kind' | 'encoding' | 'bounds' | 'minZoom' | 'maxZoom' | 'tileSize'> {
  const format = (meta.format ?? '').toLowerCase();
  const words = Object.values(meta).join(' ').toLowerCase();
  let kind: MapPack['kind'];
  let encoding: MapPack['encoding'];
  if (format === 'pbf' || format === 'mvt') {
    if (!/transportation|water_name|landcover|openmaptiles/.test(words)) throw new PackError('schema');
    kind = 'vector';
  } else if (/terrarium|terrain|elevation|\bdem\b/.test(words)) {
    kind = 'terrain';
    encoding = /terrarium/.test(words) ? 'terrarium' : 'mapbox';
  } else if (['png', 'jpg', 'jpeg', 'webp'].includes(format)) {
    kind = 'raster';
  } else throw new Error('Unknown MBTiles format');
  const b = (meta.bounds ?? '').split(',').map(Number);
  return {
    kind,
    encoding,
    bounds: b.length === 4 && b.every(Number.isFinite) ? [b[0]!, b[1]!, b[2]!, b[3]!] : null,
    minZoom: Number(meta.minzoom ?? 0) || 0,
    maxZoom: Number(meta.maxzoom ?? 14) || 14,
    tileSize: 256,
  };
}

export async function removePack(pack: MapPack): Promise<void> {
  await deletePack(pack.id);
  if (pack.storage === 'native' && isNative()) await Footprint.deleteMapPack({ id: pack.id }).catch(() => undefined);
  await app.refresh();
}

export async function setPackEnabled(pack: MapPack, enabled: boolean): Promise<void> {
  await putPack({ ...pack, enabled });
  await app.refresh();
}
