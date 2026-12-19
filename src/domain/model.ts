// ============================================================
// Footprint's data: what a run or hike is, the points it was drawn
// from, the pins dropped along the way and the routes to follow.
// Everything lives on the phone (src/db); nothing here touches it.
// ============================================================

export type ActivityType = 'run' | 'hike';
export const ACTIVITY_TYPES: readonly ActivityType[] = ['run', 'hike'];

export type SessionStatus = 'recording' | 'paused' | 'done';

/** One run or hike: the plan's ActivitySession. */
export interface Session {
  id: string;
  name: string;
  type: ActivityType;
  status: SessionStatus;
  /** Epoch ms. */
  startTime: number;
  endTime: number | null;
  totalDistanceMeters: number;
  /** Time spent moving, pauses and stops left out. */
  movingTimeMs: number;
  /** Wall-clock time from start to finish, pauses left out. */
  elapsedTimeMs: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  /** The route followed, if one was. */
  routeId: string | null;
  syncedToHealthConnect: boolean;
  /** Whether the altitudes came from the barometer. */
  barometric: boolean;
  note: string;
  /** Last changed, for merging backups. */
  updatedAt: number;
  /** The line, simplified to a few dozen [lon, lat] points, for its thumbnail in lists. */
  shape?: [number, number][];
  /** A run's quickest 5 km and 10 km, ms, worked out once (src/domain/record.ts). */
  bests?: Partial<Record<'5000' | '10000', number>>;
}

/** One sample from the GPS (and barometer), the plan's TrackPoint. */
export interface TrackPoint {
  sessionId: string;
  /** Epoch ms; with sessionId, the key. */
  timestamp: number;
  latitude: number;
  longitude: number;
  /** Barometer-fused when the phone has one, else GPS; null when unknown. */
  altitudeMeters: number | null;
  accuracyMeters: number;
  speedMps: number | null;
  /** Bumps after each pause, so a pause never draws a line across the map. */
  segment: number;
}

export type WaypointCategory = 'water' | 'camp' | 'hazard' | 'viewpoint' | 'trailhead' | 'general';
export const WAYPOINT_CATEGORIES: readonly WaypointCategory[] = ['water', 'camp', 'hazard', 'viewpoint', 'trailhead', 'general'];

/** A pin and its trail note: on an activity, on a route, or on its own. */
export interface Waypoint {
  id: string;
  sessionId: string | null;
  routeId: string | null;
  name: string;
  note: string;
  category: WaypointCategory;
  latitude: number;
  longitude: number;
  elevationMeters: number | null;
  createdAt: number;
  updatedAt: number;
}

export type RouteSource = 'gpx' | 'kml' | 'geojson' | 'planned' | 'activity' | 'trail';

/** [longitude, latitude, elevation?], GeoJSON order. */
export type Coord = [number, number] | [number, number, number];

/** A route to follow: imported, planned in the app, or saved from an activity. */
export interface PlannedRoute {
  id: string;
  name: string;
  source: RouteSource;
  distanceMeters: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  /** The line, GeoJSON order, with elevation where known. */
  coordinates: Coord[];
  /** The planner's tapped points and how each leg was drawn, to edit it again. */
  plan: PlanLeg[] | null;
  /** The lists it's in: 'want', 'favourite', or a list's id. */
  lists?: string[];
  createdAt: number;
  updatedAt: number;
}

/** The two lists every phone has, and the person's own. */
export const WANT_LIST = 'want';
export const FAVOURITE_LIST = 'favourite';

/** A list of routes the person made: a holiday, a training block. */
export interface RouteList {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

/** A photo on an activity or a pin, kept on the phone, made smaller on the way in. */
export interface Photo {
  id: string;
  sessionId: string | null;
  waypointId: string | null;
  /** When it was taken: from the camera's record, else when it was added. */
  takenAt: number;
  /** Where: from the camera's record, else from the track at that time; null when neither says. */
  latitude: number | null;
  longitude: number | null;
  width: number;
  height: number;
  /** A JPEG at most 1600 px a side. */
  image: Blob;
  /** A JPEG at most 320 px a side, for grids and the map. */
  thumb: Blob;
  createdAt: number;
  updatedAt: number;
}

/** One leg of a planned route: from the previous control point to this one. */
export interface PlanLeg {
  /** The control point this leg ends at. */
  to: [number, number];
  mode: 'trail' | 'free';
  /** The leg's line, from the previous point to `to`. */
  coordinates: Coord[];
}

/** A downloaded map area: its tiles are kept in the tile store. */
export interface MapRegion {
  id: string;
  name: string;
  /** [west, south, east, north] */
  bounds: [number, number, number, number];
  minZoom: number;
  maxZoom: number;
  tileCount: number;
  bytes: number;
  /** Tiles not yet fetched; 0 when complete. */
  remaining: number;
  routeId: string | null;
  /** Satellite imagery is kept too. */
  satellite?: boolean;
  createdAt: number;
}

/** A map file side-loaded from the phone: a PMTiles or MBTiles archive. */
export interface MapPack {
  id: string;
  name: string;
  format: 'pmtiles' | 'mbtiles';
  /** What the file holds, as its metadata says. */
  kind: 'vector' | 'raster' | 'terrain';
  /** How a terrain file stores height. */
  encoding?: 'terrarium' | 'mapbox';
  /** Raster tiles are this many pixels a side. */
  tileSize?: number;
  bytes: number;
  bounds: [number, number, number, number] | null;
  minZoom: number;
  maxZoom: number;
  /** Where the file lives: a blob in IndexedDB (web) or a path the plugin owns (Android). */
  storage: 'blob' | 'native';
  enabled: boolean;
  createdAt: number;
}

export function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** The default name of an activity: "Morning run", "Evening hike". */
export function defaultSessionName(type: ActivityType, start: Date): string {
  const h = start.getHours();
  const part = h >= 5 && h < 12 ? 'Morning' : h >= 12 && h < 17 ? 'Afternoon' : h >= 17 && h < 21 ? 'Evening' : 'Night';
  return `${part} ${type}`;
}
