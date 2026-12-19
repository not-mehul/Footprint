// ============================================================
// The repository: every read and write of the person's data goes
// through here, in transactions, so an activity is never left with
// half its points or a route with pins pointing nowhere.
// ============================================================

import type { MapPack, MapRegion, Photo, PlannedRoute, RouteList, Session, TrackPoint, Waypoint } from '../domain/model';
import { newId } from '../domain/model';
import { withDefaults, type Settings } from '../domain/settings';
import { db, tileDb } from './database';

// ---------- settings ----------

export async function loadSettings(): Promise<Settings> {
  const row = await db().settings.get('settings');
  const settings = withDefaults(row?.value, newId());
  if (!row) await saveSettings(settings);
  return settings;
}

export async function saveSettings(value: Settings): Promise<void> {
  await db().settings.put({ id: 'settings', value: $plain(value) });
}

/** A Svelte state proxy can't be cloned into IndexedDB; a plain copy can. */
function $plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

// ---------- activities ----------

export async function listSessions(): Promise<Session[]> {
  return (await db().sessions.orderBy('startTime').reverse().toArray()).filter((s) => s.status === 'done');
}

/** An activity being recorded (or paused) that the app was closed during. */
export async function openSession(): Promise<Session | undefined> {
  return (await db().sessions.where('status').anyOf('recording', 'paused').toArray()).sort((a, b) => b.startTime - a.startTime)[0];
}

export const getSession = (id: string) => db().sessions.get(id);

export async function putSession(session: Session): Promise<void> {
  await db().sessions.put($plain({ ...session, updatedAt: Date.now() }));
}

/** Keeps a session's thumbnail line, without counting as a change to it (for backups). */
export async function setSessionShape(id: string, shape: [number, number][]): Promise<void> {
  await db().sessions.update(id, { shape });
}

export async function sessionPoints(sessionId: string): Promise<TrackPoint[]> {
  return db().points.where('[sessionId+timestamp]').between([sessionId, -Infinity], [sessionId, Infinity]).toArray();
}

export async function addPoints(points: readonly TrackPoint[]): Promise<void> {
  if (points.length) await db().points.bulkPut(points.map((p) => ({ ...p })));
}

/** Keeps a run's best efforts, without counting as a change to it. */
export async function setSessionBests(id: string, bests: NonNullable<Session['bests']>): Promise<void> {
  await db().sessions.update(id, { bests });
}

/** Removes an activity, its points, its pins and its photos. */
export async function deleteSession(id: string): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.sessions, d.points, d.waypoints, d.photos], async () => {
    const pins = await d.waypoints.where('sessionId').equals(id).primaryKeys();
    await d.sessions.delete(id);
    await d.points.where('sessionId').equals(id).delete();
    await d.waypoints.where('sessionId').equals(id).delete();
    await d.photos.where('sessionId').equals(id).delete();
    if (pins.length) await d.photos.where('waypointId').anyOf(pins).delete();
  });
}

/** Everything of one activity, to hold while its Undo toast is up and to put back. */
export async function takeSession(id: string) {
  const d = db();
  const [session, points, waypoints] = await Promise.all([d.sessions.get(id), sessionPoints(id), d.waypoints.where('sessionId').equals(id).toArray()]);
  const photos = [...(await d.photos.where('sessionId').equals(id).toArray()), ...(waypoints.length ? await d.photos.where('waypointId').anyOf(waypoints.map((w) => w.id)).toArray() : [])];
  return session ? { session, points, waypoints, photos } : null;
}

export async function restoreSession(held: NonNullable<Awaited<ReturnType<typeof takeSession>>>): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.sessions, d.points, d.waypoints, d.photos], async () => {
    await d.sessions.put(held.session);
    await d.points.bulkPut(held.points);
    await d.waypoints.bulkPut(held.waypoints);
    await d.photos.bulkPut(held.photos);
  });
}

/**
 * Puts activities in place of others in one go: trimmed, split or joined. Each new one replaces its points;
 * `remove` are taken away, their pins and photos moved to `moveTo`.
 */
export async function replaceSessions(next: readonly { session: Session; points: readonly TrackPoint[] }[], remove: readonly string[] = [], moveTo: string | null = null): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.sessions, d.points, d.waypoints, d.photos], async () => {
    for (const { session, points } of next) {
      await d.points.where('sessionId').equals(session.id).delete();
      await d.sessions.put($plain({ ...session, updatedAt: Date.now() }));
      await d.points.bulkPut(points.map((p) => ({ ...p, sessionId: session.id })));
    }
    for (const id of remove) {
      if (moveTo) {
        await d.waypoints.where('sessionId').equals(id).modify({ sessionId: moveTo, updatedAt: Date.now() });
        await d.photos.where('sessionId').equals(id).modify({ sessionId: moveTo, updatedAt: Date.now() });
      }
      await d.sessions.delete(id);
      await d.points.where('sessionId').equals(id).delete();
    }
  });
}

// ---------- waypoints ----------

export const sessionWaypoints = (sessionId: string) => db().waypoints.where('sessionId').equals(sessionId).sortBy('createdAt');
export const routeWaypoints = (routeId: string) => db().waypoints.where('routeId').equals(routeId).sortBy('createdAt');
export async function standaloneWaypoints(): Promise<Waypoint[]> {
  return (await db().waypoints.orderBy('createdAt').toArray()).filter((w) => !w.sessionId && !w.routeId);
}
export const allWaypoints = () => db().waypoints.toArray();
export async function putWaypoint(w: Waypoint): Promise<void> {
  await db().waypoints.put($plain({ ...w, updatedAt: Date.now() }));
}
export async function deleteWaypoint(id: string): Promise<void> {
  const d = db();
  await d.transaction('rw', d.waypoints, d.photos, async () => {
    await d.waypoints.delete(id);
    await d.photos.where('waypointId').equals(id).delete();
  });
}

// ---------- photos ----------

export const sessionPhotos = (sessionId: string) => db().photos.where('sessionId').equals(sessionId).sortBy('takenAt');
export const waypointPhotos = (waypointId: string) => db().photos.where('waypointId').equals(waypointId).sortBy('takenAt');
export const getPhoto = (id: string) => db().photos.get(id);
export async function putPhoto(p: Photo): Promise<void> {
  // Blobs go in as they are; the rest is plain data already.
  await db().photos.put({ ...p, updatedAt: Date.now() });
}
export const deletePhoto = (id: string) => db().photos.delete(id);

// ---------- route lists ----------

export const listLists = () => db().lists.orderBy('createdAt').toArray();
export async function putList(l: RouteList): Promise<void> {
  await db().lists.put($plain({ ...l, updatedAt: Date.now() }));
}
/** Removes a list; the routes in it stay, out of it. */
export async function deleteList(id: string): Promise<void> {
  const d = db();
  await d.transaction('rw', d.lists, d.routes, async () => {
    await d.lists.delete(id);
    await d.routes.toCollection().modify((r) => {
      if (r.lists?.includes(id)) {
        r.lists = r.lists.filter((x) => x !== id);
        r.updatedAt = Date.now();
      }
    });
  });
}

// ---------- routes ----------

export const listRoutes = () => db().routes.orderBy('createdAt').reverse().toArray();
export const getRoute = (id: string) => db().routes.get(id);
export async function putRoute(route: PlannedRoute, waypoints: readonly Waypoint[] = []): Promise<void> {
  const d = db();
  await d.transaction('rw', d.routes, d.waypoints, async () => {
    await d.routes.put($plain({ ...route, updatedAt: Date.now() }));
    if (waypoints.length) await d.waypoints.bulkPut($plain([...waypoints]));
  });
}
export async function takeRoute(id: string) {
  const d = db();
  const route = await d.routes.get(id);
  return route ? { route, waypoints: await routeWaypoints(id) } : null;
}
export async function deleteRoute(id: string): Promise<void> {
  const d = db();
  await d.transaction('rw', d.routes, d.waypoints, async () => {
    await d.routes.delete(id);
    await d.waypoints.where('routeId').equals(id).delete();
  });
}

// ---------- offline maps ----------

export const listRegions = () => db().regions.orderBy('createdAt').reverse().toArray();
export const putRegion = (r: MapRegion) => db().regions.put($plain(r));
export async function deleteRegion(id: string): Promise<void> {
  await db().regions.delete(id);
  // Tiles only this area needed go back to being ordinary cache.
  const t = tileDb();
  await t.tiles
    .where('regions')
    .equals(id)
    .modify((row) => {
      row.regions = row.regions.filter((r) => r !== id);
    });
}

export const listPacks = () => db().packs.orderBy('createdAt').reverse().toArray();
export const putPack = (p: MapPack) => db().packs.put($plain(p));
export async function deletePack(id: string): Promise<void> {
  await db().packs.delete(id);
  await tileDb().packBlobs.delete(id);
}

/** Links an activity to the route it went along. */
export async function linkSession(sessionId: string, routeId: string): Promise<void> {
  const s = await db().sessions.get(sessionId);
  if (s) await putSession({ ...s, routeId });
}

/** Totals for the logbook header and the restore preview. */
export async function counts() {
  const d = db();
  const [sessions, routes, waypoints] = await Promise.all([d.sessions.where('status').equals('done').count(), d.routes.count(), d.waypoints.count()]);
  return { sessions, routes, waypoints };
}
