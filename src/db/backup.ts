// ============================================================
// Making and restoring backups against the database.
// ============================================================

import { buildBackup, mergePlan, unpackPoint, type BackupDoc, type BackupPhoto } from '../domain/backup';
import type { Settings } from '../domain/settings';
import type { Photo, TrackPoint } from '../domain/model';
import { db } from './database';

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('unreadable'));
    r.readAsDataURL(blob);
  });
}

async function fromDataUrl(url: string): Promise<Blob> {
  return (await fetch(url)).blob();
}

async function packPhoto(p: Photo): Promise<BackupPhoto> {
  return { ...p, image: await toDataUrl(p.image), thumb: await toDataUrl(p.thumb) };
}

async function unpackPhoto(p: BackupPhoto): Promise<Photo> {
  return { ...p, image: await fromDataUrl(p.image), thumb: await fromDataUrl(p.thumb) };
}

export async function makeBackup(settings: Settings, now = new Date()): Promise<BackupDoc> {
  const d = db();
  const sessions = await d.sessions.where('status').equals('done').toArray();
  const points = new Map<string, TrackPoint[]>();
  for (const s of sessions) points.set(s.id, await d.points.where('[sessionId+timestamp]').between([s.id, -Infinity], [s.id, Infinity]).toArray());
  return buildBackup({ sessions, points, waypoints: await d.waypoints.toArray(), routes: await d.routes.toArray(), lists: await d.lists.toArray(), photos: await Promise.all((await d.photos.toArray()).map(packPhoto)), settings }, now);
}

/** Puts a backup on the phone. Merge keeps what only this phone has; replace doesn't. */
export async function restoreBackup(doc: BackupDoc, mode: 'merge' | 'replace'): Promise<{ added: number; here: number }> {
  const d = db();
  const before = await d.sessions.where('status').equals('done').toArray();
  const plan = mergePlan(before, doc.sessions);
  // Blobs are made before the transaction: it can't wait on anything else.
  const photos = await Promise.all(doc.photos.map(unpackPhoto));
  await d.transaction('rw', [d.sessions, d.points, d.waypoints, d.routes, d.lists, d.photos], async () => {
    if (mode === 'replace') {
      await Promise.all([d.sessions.where('status').equals('done').delete(), d.waypoints.clear(), d.routes.clear(), d.lists.clear(), d.photos.clear()]);
      const ids = before.map((s) => s.id);
      await d.points.where('sessionId').anyOf(ids).delete();
    }
    for (const s of doc.sessions) {
      const { points, ...session } = s;
      await d.points.where('sessionId').equals(s.id).delete();
      await d.sessions.put(session);
      await d.points.bulkPut(points.map((p) => unpackPoint(s.id, p)));
    }
    await d.waypoints.bulkPut(doc.waypoints);
    await d.routes.bulkPut(doc.routes);
    await d.lists.bulkPut(doc.lists);
    await d.photos.bulkPut(photos);
  });
  return { added: plan.added, here: mode === 'merge' ? plan.replaced : 0 };
}
