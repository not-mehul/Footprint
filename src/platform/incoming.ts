// ============================================================
// What arrives from outside: footprint:// links from the other Dusk &
// Dawn apps (style.md §14.1), and GPX, KML and GeoJSON files opened with
// or shared to Footprint (the plugin reads them and sends the text).
// Links only open a screen; a file only opens the import sheet, which
// asks before anything is kept.
// ============================================================

import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { parseLink } from './links';
import { Footprint } from './native';

export async function listenForLinks(open: (action: string, params: Record<string, string>) => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const handle = (url: string | undefined) => {
    const link = url ? parseLink(url, 'footprint') : null;
    if (link) open(link.action, link.params);
  };
  await App.addListener('appUrlOpen', ({ url }) => handle(url));
  handle((await App.getLaunchUrl())?.url);
}

export async function listenForFiles(open: (file: { name: string; text: string }) => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await Footprint.addListener('openFile', (e) => open(e));
}
