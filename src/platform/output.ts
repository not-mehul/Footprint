// ============================================================
// Getting a file out: the share sheet (to Strava, Drive, email) or a
// place the person picks with the system's file picker.
// ============================================================

import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Footprint } from './native';

const cancelled = (err: unknown) => (err as Error)?.name === 'AbortError' || /cancel/i.test(String((err as Error)?.message));

/** Hands the file to the share sheet. True once sent; false if dismissed. */
export async function shareFile(name: string, text: string): Promise<boolean> {
  const { uri } = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: name, files: [uri] });
    return true;
  } catch {
    return false;
  }
}

/** Saves the file where the person picks. True once saved. */
export async function saveFile(name: string, text: string, type: string): Promise<boolean> {
  const { saved } = await Footprint.saveDocument({ name, mime: type, text });
  return saved;
}

export const MIME = { gpx: 'application/gpx+xml', geojson: 'application/geo+json', json: 'application/json' } as const;

/** Hands text to the share sheet, else copies it. Says which it did. */
export async function shareText(title: string, text: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try {
    await Share.share({ title, text });
    return 'shared';
  } catch (err) {
    if (cancelled(err)) return 'cancelled';
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}

/** Copies text to the clipboard. True once copied. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('unreadable'));
    r.readAsDataURL(blob);
  });
}

/** Text with files (a map image, a GPX) to the share sheet; the text alone if the files can't be written. */
export async function shareWithFiles(title: string, text: string, files: readonly { name: string; blob: Blob }[]): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  let uris: string[];
  try {
    uris = [];
    for (const f of files) uris.push((await Filesystem.writeFile({ path: f.name, data: await base64Of(f.blob), directory: Directory.Cache })).uri);
  } catch {
    return shareText(title, text);
  }
  try {
    await Share.share({ title, text, files: uris });
    return 'shared';
  } catch (err) {
    if (cancelled(err)) return 'cancelled';
  }
  return shareText(title, text);
}
