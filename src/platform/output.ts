// ============================================================
// Getting a file out: on the phone, the share sheet (to Strava, Drive,
// email) or a place the person picks with the system's file picker; in
// the browser, a download.
// ============================================================

import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Footprint } from './native';

function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Hands the file to the share sheet. True once sent; false if dismissed. */
export async function shareFile(name: string, text: string, type: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    download(name, text, type);
    return true;
  }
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
  if (!Capacitor.isNativePlatform()) {
    download(name, text, type);
    return true;
  }
  const { saved } = await Footprint.saveDocument({ name, mime: type, text });
  return saved;
}

export const MIME = { gpx: 'application/gpx+xml', geojson: 'application/geo+json', json: 'application/json' } as const;
