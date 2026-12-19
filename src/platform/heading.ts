// ============================================================
// Which way the phone faces, from its compass: the cone on the position
// dot, and the map that turns with the walker. Android's WebView gives
// `deviceorientationabsolute` (alpha measured from north); where there's
// no compass, nothing is drawn rather than a guess.
// ============================================================

type Listener = (heading: number | null) => void;

const listeners = new Set<Listener>();
let current: number | null = null;
let attached = false;

/** Degrees clockwise from north, smoothed a little so the cone doesn't shiver. */
function onOrientation(e: DeviceOrientationEvent & { webkitCompassHeading?: number }) {
  let h: number | null = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
  else if (e.absolute && typeof e.alpha === 'number') h = (360 - e.alpha) % 360;
  if (h === null || !Number.isFinite(h)) return;
  // The screen may be turned; the compass reads the phone's top.
  const turn = (globalThis.screen?.orientation?.angle ?? 0) % 360;
  h = (h + turn + 360) % 360;
  if (current === null) current = h;
  else {
    const diff = ((h - current + 540) % 360) - 180;
    current = (current + diff * 0.3 + 360) % 360;
  }
  for (const fn of listeners) fn(current);
}

/** Calls back with the heading as it changes; returns a function that stops it. */
export function watchHeading(fn: Listener): () => void {
  listeners.add(fn);
  if (!attached && typeof window !== 'undefined') {
    attached = true;
    window.addEventListener('deviceorientationabsolute', onOrientation as EventListener);
  }
  fn(current);
  return () => {
    listeners.delete(fn);
    if (!listeners.size && attached) {
      window.removeEventListener('deviceorientationabsolute', onOrientation as EventListener);
      attached = false;
      current = null;
    }
  };
}
