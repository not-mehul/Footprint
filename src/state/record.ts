// ============================================================
// Your record, the stored side: best efforts worked out once per run,
// route lists, linking an activity to its route, and editing an activity
// after the fact (run or hike, trim, split, join). Each edit counts its
// figures again from the points, the same way finishing does.
// ============================================================

import { deleteList, deleteSession, getRoute, getSession, linkSession, putList, putRoute, putSession, replaceSessions, restoreSession, sessionPoints, setSessionBests, takeSession } from '../db/store';
import { lineShape } from '../domain/geo';
import { newId, type ActivityType, type RouteList, type Session, type TrackPoint } from '../domain/model';
import { bestsOf, joinPoints, splitPoints, trimPoints } from '../domain/record';
import { computeStats, MAX_ACCURACY_M } from '../domain/stats';
import { splitUnit } from '../domain/units';
import { app } from './app.svelte';
import { ui } from './ui.svelte';

const quote = (name: string) => `“${name}”`;

// ---------- best efforts ----------

let filling = false;

/** Works out the 5 km and 10 km bests of runs that don't have them yet, a few at a time. */
export async function fillBests(sessions: readonly Session[]): Promise<void> {
  if (filling) return;
  const missing = sessions.filter((s) => s.type === 'run' && !s.bests && s.totalDistanceMeters >= 5000).slice(0, 20);
  if (!missing.length) return;
  filling = true;
  try {
    for (const s of missing) await setSessionBests(s.id, bestsOf(await sessionPoints(s.id)));
    await app.refresh();
  } finally {
    filling = false;
  }
}

// ---------- lists ----------

export async function toggleList(routeId: string, list: string): Promise<boolean> {
  const r = await getRoute(routeId);
  if (!r) return false;
  const lists = r.lists ?? [];
  const now = !lists.includes(list);
  await putRoute({ ...r, lists: now ? [...lists, list] : lists.filter((l) => l !== list) });
  await app.refresh();
  return now;
}

export async function makeList(name: string, routeId: string | null = null): Promise<RouteList | null> {
  const clean = name.trim();
  if (!clean) return null;
  const now = Date.now();
  const list: RouteList = { id: newId(), name: clean, createdAt: now, updatedAt: now };
  await putList(list);
  if (routeId) await toggleList(routeId, list.id);
  await app.refresh();
  return list;
}

export async function renameList(list: RouteList, name: string): Promise<void> {
  if (!name.trim()) return;
  await putList({ ...list, name: name.trim() });
  await app.refresh();
}

export async function removeList(list: RouteList): Promise<void> {
  await deleteList(list.id);
  if (app.settings.routeFilter === list.id) await app.set({ routeFilter: 'all' });
  await app.refresh();
  ui.notify(`Deleted the list ${quote(list.name)}. Its routes are still here.`, 'info');
}

export async function linkToRoute(sessionId: string, routeId: string): Promise<void> {
  await linkSession(sessionId, routeId);
  await app.refresh();
}

// ---------- editing an activity ----------

/** An activity's figures counted again from its points. */
function rebuilt(base: Session, points: readonly TrackPoint[], type: ActivityType = base.type): Session {
  const { stats } = computeStats(points, type, splitUnit(app.settings.units), base.barometric);
  const good = points.filter((p) => p.accuracyMeters <= MAX_ACCURACY_M);
  return {
    ...base,
    type,
    startTime: points[0]?.timestamp ?? base.startTime,
    endTime: points[points.length - 1]?.timestamp ?? base.endTime,
    totalDistanceMeters: stats.distance,
    movingTimeMs: stats.movingMs,
    elapsedTimeMs: stats.elapsedMs,
    elevationGainMeters: stats.gain,
    elevationLossMeters: stats.loss,
    shape: lineShape(good.map((p) => [p.longitude, p.latitude] as [number, number])),
    bests: type === 'run' ? bestsOf(points) : undefined,
    // Health Connect holds the old figures; it can be sent again.
    syncedToHealthConnect: false,
  };
}

/** Holds the activities an edit changes, for its Undo. */
async function hold(ids: readonly string[]) {
  return (await Promise.all(ids.map((id) => takeSession(id)))).filter((h) => h !== null);
}

async function undoable(message: string, held: Awaited<ReturnType<typeof hold>>, made: readonly string[]) {
  await app.refresh();
  ui.notify(message, 'success', {
    label: 'Undo',
    run: () =>
      void (async () => {
        // Everything the edit made goes, and what it changed comes back as it was, pins and photos too.
        for (const id of new Set([...made, ...held.map((h) => h.session.id)])) await deleteSession(id);
        for (const h of held) await restoreSession(h);
        await app.refresh();
      })(),
  });
}

export async function changeType(id: string, type: ActivityType): Promise<void> {
  const s = await getSession(id);
  if (!s || s.type === type) return;
  const points = await sessionPoints(id);
  await putSession(rebuilt(s, points, type));
  await app.refresh();
}

/** Keeps the points from `from` to `to`: the walk to the car left off. */
export async function trimActivity(id: string, from: number, to: number): Promise<void> {
  const s = await getSession(id);
  if (!s) return;
  const points = await sessionPoints(id);
  const kept = trimPoints(points, from, to);
  if (kept.length < 2 || kept.length === points.length) return;
  const held = await hold([id]);
  await replaceSessions([{ session: rebuilt(s, kept), points: kept }]);
  await undoable(`Trimmed ${quote(s.name)}.`, held, [id]);
}

/** Two activities from one, cut at point `at`; the second opens. */
export async function splitActivity(id: string, at: number): Promise<string | null> {
  const s = await getSession(id);
  if (!s) return null;
  const points = await sessionPoints(id);
  if (at < 1 || at > points.length - 2) return null;
  const second = newId();
  const [a, b] = splitPoints(points, at, id, second);
  const held = await hold([id]);
  await replaceSessions([
    { session: rebuilt({ ...s, name: `${s.name} (1)` }, a), points: a },
    { session: rebuilt({ ...s, id: second, name: `${s.name} (2)`, note: '' }, b), points: b },
  ]);
  await undoable(`Split ${quote(s.name)} in two.`, held, [id, second]);
  return second;
}

/** One activity from two: the earlier keeps its name, and takes the later's pins and photos. */
export async function joinActivities(a: string, b: string): Promise<string | null> {
  const [sa, sb] = await Promise.all([getSession(a), getSession(b)]);
  if (!sa || !sb) return null;
  const [first, second] = sa.startTime <= sb.startTime ? [sa, sb] : [sb, sa];
  const points = joinPoints(await sessionPoints(first.id), await sessionPoints(second.id), first.id);
  const held = await hold([first.id, second.id]);
  const note = [first.note, second.note].filter(Boolean).join('\n\n');
  await replaceSessions([{ session: rebuilt({ ...first, note, barometric: first.barometric && second.barometric }, points), points }], [second.id], first.id);
  await undoable(`Joined ${quote(first.name)} and ${quote(second.name)}.`, held, [first.id]);
  return first.id;
}
