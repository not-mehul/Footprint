// ============================================================
// MapLibre, loaded the first time a map is shown (it is the largest
// part of the app), with Footprint's `fp://` protocol and the contour
// generator registered once.
// ============================================================

import type * as MapLibre from 'maplibre-gl';
// MapLibre 6 runs its tile work in a module worker of its own; Vite ships it as a file.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { contourThresholds, demSource, registerDem } from './dem';
import { PROTOCOL, protocolHandler } from './tilecache';

let loading: Promise<typeof MapLibre> | null = null;

export function loadMapLibre(): Promise<typeof MapLibre> {
  loading ??= (async () => {
    const lib = await import('maplibre-gl');
    lib.setWorkerUrl(workerUrl);
    lib.addProtocol(PROTOCOL, protocolHandler as never);
    registerDem(lib as never);
    return lib;
  })();
  return loading;
}

/** The URL contour tiles are asked for, labelled in metres or feet. */
export function contourUrl(imperial: boolean): string {
  return demSource().contourProtocolUrl({
    thresholds: contourThresholds(imperial),
    multiplier: imperial ? 3.28084 : 1,
    elevationKey: 'ele',
    levelKey: 'level',
    contourLayer: 'contours',
    overzoom: 1,
  });
}
