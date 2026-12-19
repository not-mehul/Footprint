// ============================================================
// What the buttons do: start and finish, delete with Undo, export,
// import, Health Connect. Screens call these; these call the stores.
// ============================================================

import { addPoints, deleteRoute, deleteSession, getRoute, getSession, putRoute, putSession, putWaypoint, restoreSession, routeWaypoints, sessionPoints, sessionWaypoints, takeRoute, takeSession } from '../db/store';
import { fileName, hasTimes, ImportError, joinLines, parseTrackFile, routeToGeoJson, routeToGpx, sessionToGeoJson, sessionToGpx, type ImportResult } from '../domain/formats';
import { lineLength, simplify } from '../domain/geo';
import { reversedRoute } from '../domain/plan';
import { newId, type ActivityType, type Coord, type PlannedRoute, type Session, type TrackPoint, type Waypoint } from '../domain/model';
import { computeStats, lineClimb, linesClimb } from '../domain/stats';
import { splitUnit } from '../domain/units';
import { Footprint, isNative } from '../platform/native';
import { tick } from 'dusk-dawn';
import { MIME, saveFile, shareFile } from '../platform/output';
import { app } from './app.svelte';
import { celebrateFinish } from './delight';
import { recorder } from './recorder.svelte';
import { ui } from './ui.svelte';

const quote = (name: string) => `“${name}”`;

/** Quick Start: records the last profile at once, opening the live screen. */
export async function quickStart(type: ActivityType = app.settings.lastActivityType, routeId: string | null = null): Promise<void> {
  if (recorder.active) {
    ui.open({ kind: 'live' });
    return;
  }
  try {
    const ok = await recorder.start(type, routeId);
    if (!ok) {
      ui.notify('Footprint needs your location to record. Allow it in the phone’s settings.', 'error', isNative() ? { label: 'Settings', run: () => void Footprint.openAppSettings() } : undefined);
      return;
    }
  } catch {
    ui.notify('Couldn’t start recording. Check that location is on, and try again.', 'error');
    return;
  }
  ui.open({ kind: 'live' });
}

/** Stop: keeps the activity and opens its summary in place of the live screen. */
export async function finishActivity(): Promise<void> {
  if (!recorder.active) return;
  const session = await recorder.stop();
  if (!session) {
    if (ui.screen?.kind === 'live') ui.close();
    ui.notify('Nothing was recorded, so nothing was kept.', 'info');
    return;
  }
  if (ui.screen?.kind === 'live') ui.open({ kind: 'activity', id: session.id, fresh: true }, true);
  else ui.open({ kind: 'activity', id: session.id, fresh: true });
  void celebrateFinish(session);
  if (app.settings.healthConnectAuto && isNative()) void sendToHealth(session.id, true);
}

/** Deletes an activity at once, with Undo for six seconds (style.md §8.12). */
export async function removeActivity(id: string): Promise<void> {
  const held = await takeSession(id);
  if (!held) return;
  await deleteSession(id);
  await app.refresh();
  ui.notify(`Deleted ${quote(held.session.name)}.`, 'info', {
    label: 'Undo',
    run: () => void restoreSession(held).then(() => app.refresh()),
  });
}

export async function removeRoute(id: string): Promise<void> {
  const held = await takeRoute(id);
  if (!held) return;
  await deleteRoute(id);
  await app.refresh();
  ui.notify(`Deleted ${quote(held.route.name)}.`, 'info', {
    label: 'Undo',
    run: () => void putRoute(held.route, held.waypoints).then(() => app.refresh()),
  });
}

export async function renameActivity(id: string, name: string): Promise<void> {
  const s = await getSession(id);
  if (!s || !name.trim()) return;
  await putSession({ ...s, name: name.trim() });
  await app.refresh();
}

export async function renameRoute(id: string, name: string): Promise<void> {
  const r = await getRoute(id);
  if (!r || !name.trim()) return;
  await putRoute({ ...r, name: name.trim() });
  await app.refresh();
}

export async function reverseRoute(id: string): Promise<void> {
  const r = await getRoute(id);
  if (!r) return;
  await putRoute(reversedRoute(r));
  await app.refresh();
  ui.notify(`${quote(r.name)} now runs the other way.`, 'success');
}

// ---------- export ----------

export type ExportFormat = 'gpx' | 'geojson';

export async function exportActivity(id: string, format: ExportFormat, how: 'share' | 'save'): Promise<void> {
  const session = await getSession(id);
  if (!session) return;
  const [points, waypoints] = await Promise.all([sessionPoints(id), sessionWaypoints(id)]);
  const text = format === 'gpx' ? sessionToGpx(session, points, waypoints) : sessionToGeoJson(session, points, waypoints);
  await deliver(fileName(session.name, session.startTime, format), text, format, how);
}

export async function exportRoute(id: string, format: ExportFormat, how: 'share' | 'save'): Promise<void> {
  const route = await getRoute(id);
  if (!route) return;
  const waypoints = await routeWaypoints(id);
  const text = format === 'gpx' ? routeToGpx(route, waypoints) : routeToGeoJson(route, waypoints);
  await deliver(fileName(route.name, route.createdAt, format), text, format, how);
}

async function deliver(name: string, text: string, format: ExportFormat, how: 'share' | 'save') {
  try {
    const done = how === 'share' ? await shareFile(name, text, MIME[format]) : await saveFile(name, text, MIME[format]);
    if (done && how === 'save') ui.notify(`Saved ${quote(name)}.`, 'success');
  } catch {
    ui.notify('Couldn’t write the file. Nothing was changed; try again.', 'error');
  }
}

// ---------- routes from activities and files ----------

/** Keeps an activity's line as a route to follow another day. */
export async function saveActivityAsRoute(id: string): Promise<PlannedRoute | null> {
  const session = await getSession(id);
  if (!session) return null;
  const points = await sessionPoints(id);
  const coords: Coord[] = points.filter((p) => p.accuracyMeters <= 35).map((p) => (p.altitudeMeters === null ? [p.longitude, p.latitude] : [p.longitude, p.latitude, p.altitudeMeters]));
  const made = makeRoute(session.name, 'activity', simplify(coords, 3));
  if (!made) return null;
  // The activity's own climb, so the route kept from it shows the same figure.
  const route: PlannedRoute = { ...made, elevationGainMeters: session.elevationGainMeters, elevationLossMeters: session.elevationLossMeters };
  await putRoute(route);
  await app.refresh();
  ui.notify(`Saved ${quote(route.name)} as a route.`, 'success', { label: 'Open', run: () => ui.open({ kind: 'route', id: route.id }) });
  return route;
}

/**
 * A route from its line. Climb is counted from `heights` when given (a file's
 * tracks before the line is simplified, so a route and an activity from the
 * same file agree), otherwise from the line itself.
 */
export function makeRoute(name: string, source: PlannedRoute['source'], coordinates: Coord[], plan: PlannedRoute['plan'] = null, heights?: readonly (readonly (number | undefined)[])[]): PlannedRoute | null {
  if (coordinates.length < 2) return null;
  const climb = heights ? linesClimb(heights) : lineClimb(coordinates.map((c) => c[2]));
  const now = Date.now();
  return {
    id: newId(),
    name,
    source,
    distanceMeters: lineLength(coordinates),
    elevationGainMeters: climb.gain,
    elevationLossMeters: climb.loss,
    coordinates,
    plan,
    createdAt: now,
    updatedAt: now,
  };
}

/** Reads a picked or shared file and opens the import sheet. */
export async function readImport(file: { name: string; text: string }): Promise<void> {
  ui.importing = file;
}

export function parseImport(file: { name: string; text: string }): ImportResult | string {
  try {
    return parseTrackFile(file.name, file.text);
  } catch (err) {
    const reason = err instanceof ImportError ? err.message : '';
    return reason === 'too-large'
      ? 'That file is too large to import (over 40 MB).'
      : reason === 'empty'
        ? 'That file holds no track, route or waypoints.'
        : 'Footprint reads GPX, KML and GeoJSON files. That one isn’t any of them.';
  }
}

export const importHasTimes = hasTimes;

/** Keeps an import as a route (and its pins), or as an activity when it carries times. */
export async function keepImport(result: ImportResult, as: 'route' | 'activity', name: string, type: ActivityType = 'hike'): Promise<string | null> {
  const now = Date.now();
  if (as === 'route') {
    const heights = result.lines.map((l) => l.coordinates.map((c) => c[2]));
    const route = makeRoute(name || result.name, result.format, simplify(joinLines(result.lines), 1), null, heights);
    const routeId = route?.id ?? null;
    const pins: Waypoint[] = result.waypoints.map((w) => ({ ...w, id: newId(), sessionId: null, routeId, createdAt: now, updatedAt: now }));
    if (route) await putRoute(route, pins);
    else for (const p of pins) await putWaypoint(p);
    await app.refresh();
    return routeId;
  }
  const id = newId();
  const points: TrackPoint[] = [];
  result.lines.forEach((line, segment) =>
    line.coordinates.forEach((c, i) => {
      const t = line.times[i];
      if (t === null || t === undefined) return;
      points.push({ sessionId: id, timestamp: t, latitude: c[1], longitude: c[0], altitudeMeters: c[2] ?? null, accuracyMeters: 5, speedMps: null, segment });
    }),
  );
  points.sort((a, b) => a.timestamp - b.timestamp);
  const dedup = points.filter((p, i) => i === 0 || p.timestamp > points[i - 1]!.timestamp);
  if (dedup.length < 2) return null;
  const { stats } = computeStats(dedup, type, splitUnit(app.settings.units));
  const session: Session = {
    id,
    name: name || result.name,
    type,
    status: 'done',
    startTime: dedup[0]!.timestamp,
    endTime: dedup[dedup.length - 1]!.timestamp,
    totalDistanceMeters: stats.distance,
    movingTimeMs: stats.movingMs,
    elapsedTimeMs: stats.elapsedMs,
    elevationGainMeters: stats.gain,
    elevationLossMeters: stats.loss,
    routeId: null,
    syncedToHealthConnect: false,
    barometric: false,
    note: '',
    updatedAt: now,
  };
  await putSession(session);
  await addPoints(dedup);
  for (const w of result.waypoints) await putWaypoint({ ...w, id: newId(), sessionId: id, routeId: null, createdAt: now, updatedAt: now });
  await app.refresh();
  return id;
}

// ---------- Health Connect ----------

/** Writes an activity to Health Connect. Quiet when automatic and it can't. */
export async function sendToHealth(id: string, automatic = false): Promise<boolean> {
  if (!isNative()) {
    if (!automatic) ui.notify('Health Connect is on Android phones only.', 'info');
    return false;
  }
  const session = await getSession(id);
  if (!session || session.endTime === null) return false;
  try {
    const { status, granted } = await Footprint.healthStatus();
    if (status !== 'available') {
      if (!automatic)
        ui.notify(status === 'needs-update' ? 'Health Connect needs an update first.' : 'Health Connect isn’t on this phone.', 'info', status === 'needs-update' ? { label: 'Update', run: () => void Footprint.healthOpenSettings() } : undefined);
      return false;
    }
    if (!granted) {
      if (automatic) return false;
      const asked = await Footprint.healthRequest();
      if (!asked.granted) {
        ui.notify('Footprint can’t write to Health Connect without its permission.', 'info');
        return false;
      }
    }
    const points = await sessionPoints(id);
    const { written } = await Footprint.healthWrite({
      id: session.id,
      title: session.name,
      type: session.type,
      startTime: session.startTime,
      endTime: session.endTime,
      distanceMeters: session.totalDistanceMeters,
      elevationGainMeters: session.elevationGainMeters,
      route: points.map((p) => [p.timestamp, p.latitude, p.longitude, p.altitudeMeters]),
    });
    if (written) {
      await putSession({ ...session, syncedToHealthConnect: true });
      await app.refresh();
      ui.notify(`Sent ${quote(session.name)} to Health Connect.`, 'success');
    }
    return written;
  } catch {
    if (!automatic) ui.notify('Couldn’t reach Health Connect. The activity is safe here; try again.', 'error');
    return false;
  }
}

// ---------- pins ----------

/**
 * A pin dropped in one tap on the trail: a "Note" where the walker stands,
 * kept at once, with Edit in the toast for a kind, a name or a note.
 */
export async function quickPin(at: { sessionId: string | null; routeId?: string | null; latitude: number; longitude: number; elevationMeters: number | null }): Promise<void> {
  const now = Date.now();
  const time = new Date(now).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const pin: Waypoint = {
    id: newId(),
    sessionId: at.sessionId,
    routeId: at.routeId ?? null,
    name: `Pin at ${time}`,
    note: '',
    category: 'general',
    latitude: at.latitude,
    longitude: at.longitude,
    elevationMeters: at.elevationMeters,
    createdAt: now,
    updatedAt: now,
  };
  await putWaypoint(pin);
  await app.refresh();
  tick();
  ui.notify(`Pinned ${quote(pin.name)}.`, 'success', {
    label: 'Edit',
    run: () => (ui.waypointDraft = { id: pin.id, sessionId: pin.sessionId, routeId: pin.routeId, latitude: pin.latitude, longitude: pin.longitude, elevationMeters: pin.elevationMeters }),
  });
}
