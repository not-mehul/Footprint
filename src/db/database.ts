// ============================================================
// Where everything lives: IndexedDB, through Dexie. Two databases:
// `footprint` holds what the person made (activities and their points,
// pins, routes, the map areas they chose, settings) and is what a
// backup carries; `footprint-tiles` holds map tiles, which can always be
// fetched again, so clearing it never loses anything of theirs.
// ============================================================

import Dexie, { type EntityTable, type Table } from 'dexie';
import type { MapPack, MapRegion, Photo, PlannedRoute, RouteList, Session, TrackPoint, Waypoint } from '../domain/model';
import type { Settings } from '../domain/settings';

export interface SettingsRow {
  id: 'settings';
  value: Settings;
}

export type FootprintDb = Dexie & {
  sessions: EntityTable<Session, 'id'>;
  points: Table<TrackPoint, [string, number]>;
  waypoints: EntityTable<Waypoint, 'id'>;
  routes: EntityTable<PlannedRoute, 'id'>;
  regions: EntityTable<MapRegion, 'id'>;
  packs: EntityTable<MapPack, 'id'>;
  settings: EntityTable<SettingsRow, 'id'>;
  lists: EntityTable<RouteList, 'id'>;
  photos: EntityTable<Photo, 'id'>;
};

export function openDatabase(name = 'footprint'): FootprintDb {
  const db = new Dexie(name) as FootprintDb;
  // Only indexed fields are listed; anything else on a row is stored as it
  // is, so a new field needs no migration, only a new index does.
  db.version(1).stores({
    sessions: 'id, startTime, status, type',
    points: '[sessionId+timestamp], sessionId',
    waypoints: 'id, sessionId, routeId, createdAt',
    routes: 'id, createdAt',
    regions: 'id, createdAt',
    packs: 'id, createdAt',
    settings: 'id',
  });
  // Route lists, and photos on activities and pins.
  db.version(2).stores({
    lists: 'id, createdAt',
    photos: 'id, sessionId, waypointId, takenAt',
  });
  return db;
}

/** One stored tile: a vector tile, a terrain tile, a font range or a style document. */
export interface TileRow {
  /** The request URL, without query noise. */
  key: string;
  data: ArrayBuffer;
  bytes: number;
  fetchedAt: number;
  /** Downloaded areas that need it; an empty list means it came from browsing and may be cleared. */
  regions: string[];
}

/** The blob of a map file side-loaded in the browser (on Android the plugin keeps the file). */
export interface PackBlobRow {
  id: string;
  blob: Blob;
}

export type TileDb = Dexie & {
  tiles: EntityTable<TileRow, 'key'>;
  packBlobs: EntityTable<PackBlobRow, 'id'>;
};

export function openTileDatabase(name = 'footprint-tiles'): TileDb {
  const db = new Dexie(name) as TileDb;
  db.version(1).stores({
    tiles: 'key, fetchedAt, *regions',
    packBlobs: 'id',
  });
  return db;
}

let main: FootprintDb | null = null;
let tiles: TileDb | null = null;
export const db = (): FootprintDb => (main ??= openDatabase());
export const tileDb = (): TileDb => (tiles ??= openTileDatabase());

/** For tests: use these databases instead. */
export function useDatabases(next: { main?: FootprintDb; tiles?: TileDb }): void {
  if (next.main) main = next.main;
  if (next.tiles) tiles = next.tiles;
}
