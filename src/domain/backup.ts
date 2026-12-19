// ============================================================
// A backup: one JSON file with every activity (and its points), pin,
// route and setting worth carrying to another phone. Map tiles stay
// behind: they can be downloaded again. Restoring merges by id (the
// backup's copy wins where both have one) or replaces everything.
// ============================================================

import type { Photo, PlannedRoute, RouteList, Session, TrackPoint, Waypoint } from './model';
import type { Settings } from './settings';

export const BACKUP_FILE = 'footprint-backup.json';
export const BACKUP_VERSION = 1;

/** A point as [timestamp, lat, lon, altitude, accuracy, speed, segment]: a third the size of an object. */
type PackedPoint = [number, number, number, number | null, number, number | null, number];

export interface BackupDoc {
  app: 'footprint';
  version: number;
  exportedAt: string;
  deviceId: string;
  sessions: (Session & { points: PackedPoint[] })[];
  waypoints: Waypoint[];
  routes: PlannedRoute[];
  /** Route lists (version 1 files from before lists have none). */
  lists: RouteList[];
  /** Photos, their images as data: URLs (JPEG). */
  photos: BackupPhoto[];
  /** The choices worth carrying over; the map's last view and the backup folder stay with the phone. */
  settings: Partial<Settings>;
}

/** A photo in a backup: the same fields, its two images as data: URLs. */
export type BackupPhoto = Omit<Photo, 'image' | 'thumb'> & { image: string; thumb: string };

export class BackupError extends Error {}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export function packPoint(p: TrackPoint): PackedPoint {
  return [p.timestamp, round(p.latitude, 7), round(p.longitude, 7), p.altitudeMeters === null ? null : round(p.altitudeMeters, 1), round(p.accuracyMeters, 1), p.speedMps === null ? null : round(p.speedMps, 2), p.segment];
}

export function unpackPoint(sessionId: string, p: PackedPoint): TrackPoint {
  return { sessionId, timestamp: p[0], latitude: p[1], longitude: p[2], altitudeMeters: p[3], accuracyMeters: p[4], speedMps: p[5], segment: p[6] };
}

const CARRIED: (keyof Settings)[] = ['theme', 'haptics', 'units', 'lastActivityType', 'batterySaver', 'keepScreenOn', 'offRouteAlerts', 'offRouteThresholdM', 'turnAlerts', 'alertSound', 'contours', 'hillshade', 'terrain3d', 'autoCache', 'onlineRouting'];

export function buildBackup(data: { sessions: Session[]; points: Map<string, TrackPoint[]>; waypoints: Waypoint[]; routes: PlannedRoute[]; lists?: RouteList[]; photos?: BackupPhoto[]; settings: Settings }, now = new Date()): BackupDoc {
  const settings: Partial<Settings> = {};
  for (const key of CARRIED) (settings as Record<string, unknown>)[key] = data.settings[key];
  return {
    app: 'footprint',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    deviceId: data.settings.deviceId,
    sessions: data.sessions.map((s) => ({ ...s, points: (data.points.get(s.id) ?? []).map(packPoint) })),
    waypoints: data.waypoints,
    routes: data.routes,
    lists: data.lists ?? [],
    photos: data.photos ?? [],
    settings,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Reads and checks a backup file; throws BackupError if it isn't one. */
export function readBackup(text: string): BackupDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new BackupError('not-json');
  }
  if (!isObj(raw) || raw.app !== 'footprint') throw new BackupError('not-footprint');
  if (typeof raw.version !== 'number' || raw.version > BACKUP_VERSION) throw new BackupError('newer');
  const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObj) : []);
  const sessions = list(raw.sessions).filter((s) => typeof s.id === 'string' && typeof s.startTime === 'number') as unknown as BackupDoc['sessions'];
  for (const s of sessions) {
    s.points = Array.isArray(s.points) ? s.points.filter((p) => Array.isArray(p) && p.length >= 7 && typeof p[0] === 'number' && typeof p[1] === 'number' && typeof p[2] === 'number') : [];
    s.status = 'done';
  }
  return {
    app: 'footprint',
    version: raw.version,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
    sessions,
    waypoints: list(raw.waypoints).filter((w) => typeof w.id === 'string' && typeof w.latitude === 'number') as unknown as Waypoint[],
    routes: list(raw.routes).filter((r) => typeof r.id === 'string' && Array.isArray(r.coordinates)) as unknown as PlannedRoute[],
    lists: list(raw.lists).filter((l) => typeof l.id === 'string' && typeof l.name === 'string') as unknown as RouteList[],
    photos: list(raw.photos).filter((p) => typeof p.id === 'string' && typeof p.image === 'string' && p.image.startsWith('data:image/') && typeof p.thumb === 'string' && p.thumb.startsWith('data:image/')) as unknown as BackupPhoto[],
    settings: isObj(raw.settings) ? (raw.settings as Partial<Settings>) : {},
  };
}

export interface RestoreCounts {
  added: number;
  replaced: number;
  kept: number;
}

/** What a merge would do with each kind: the backup's copy wins where both have one. */
export function mergePlan<T extends { id: string }>(here: readonly T[], backup: readonly T[]): RestoreCounts {
  const ids = new Set(here.map((x) => x.id));
  const replaced = backup.filter((x) => ids.has(x.id)).length;
  return { added: backup.length - replaced, replaced, kept: here.length - replaced };
}
