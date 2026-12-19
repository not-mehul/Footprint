// ============================================================
// Photos on an activity or a pin: picked (or taken) on the phone, made
// smaller (1600 px, and a 320 px thumbnail), placed by the camera's own
// record of where it was or, failing that, where the track was at the
// time it was taken. Kept in IndexedDB with everything else, and carried
// in backups. Making them again drops the rest of the camera's record.
// ============================================================

import { deletePhoto, getSession, putPhoto, sessionPoints } from '../db/store';
import { placeAt, readExif } from '../domain/exif';
import { newId, type Photo, type Waypoint } from '../domain/model';
import { app } from './app.svelte';
import { ui } from './ui.svelte';

const BIG = 1600;
const SMALL = 320;

async function scaled(bitmap: ImageBitmap, max: number, quality: number): Promise<{ blob: Blob; width: number; height: number }> {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * k));
  const height = Math.max(1, Math.round(bitmap.height * k));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('no image');
  return { blob, width, height };
}

/** Adds photos to an activity or a pin. Says how many were kept. */
export async function addPhotos(files: readonly File[], to: { sessionId?: string | null; waypoint?: Waypoint | null }): Promise<number> {
  const sessionId = to.sessionId ?? to.waypoint?.sessionId ?? null;
  const session = sessionId ? await getSession(sessionId) : null;
  const track = session ? await sessionPoints(session.id) : [];
  let kept = 0;
  for (const file of files) {
    if (!file.type.startsWith('image/') || file.size > 40 * 1024 * 1024) continue;
    try {
      const facts = readExif(await file.arrayBuffer());
      // Turned the right way up by the browser, as the camera recorded it.
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const big = await scaled(bitmap, BIG, 0.82);
      const small = await scaled(bitmap, SMALL, 0.75);
      bitmap.close();
      const takenAt = facts.takenAt ?? (file.lastModified || Date.now());
      const fromTrack = facts.latitude === null ? placeAt(track, takenAt) : null;
      const now = Date.now();
      const photo: Photo = {
        id: newId(),
        sessionId: to.waypoint ? null : sessionId,
        waypointId: to.waypoint?.id ?? null,
        takenAt,
        latitude: facts.latitude ?? fromTrack?.[0] ?? to.waypoint?.latitude ?? null,
        longitude: facts.longitude ?? fromTrack?.[1] ?? to.waypoint?.longitude ?? null,
        width: big.width,
        height: big.height,
        image: big.blob,
        thumb: small.blob,
        createdAt: now,
        updatedAt: now,
      };
      await putPhoto(photo);
      kept++;
    } catch (err) {
      console.error('Photo not kept', err);
    }
  }
  if (kept < files.length) ui.notify(kept ? `Kept ${kept} of ${files.length} photos; the others couldn’t be read.` : 'That photo couldn’t be read.', 'error');
  else ui.notify(kept === 1 ? 'Photo kept.' : `${kept} photos kept.`, 'success');
  app.revision++;
  return kept;
}

export async function removePhoto(photo: Photo): Promise<void> {
  await deletePhoto(photo.id);
  app.revision++;
  ui.notify('Photo removed.', 'info', { label: 'Undo', run: () => void putPhoto(photo).then(() => app.revision++) });
}

/** Object URLs for blobs, made once and let go together. */
export class PhotoUrls {
  private urls = new Map<string, string>();
  get(key: string, blob: Blob): string {
    let url = this.urls.get(key);
    if (!url) {
      url = URL.createObjectURL(blob);
      this.urls.set(key, url);
    }
    return url;
  }
  clear(): void {
    for (const url of this.urls.values()) URL.revokeObjectURL(url);
    this.urls.clear();
  }
}
