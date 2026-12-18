// Keeping the screen on while the live screen is open, when asked to
// (Settings). The plugin's window flag on Android, the Wake Lock API in
// the browser. Released the moment the screen closes.

import { Footprint, isNative } from './native';

export function keepAwake(): () => void {
  let released = false;
  let lock: WakeLockSentinel | null = null;
  if (isNative()) {
    void Footprint.keepScreenOn({ on: true }).catch(() => undefined);
    return () => void Footprint.keepScreenOn({ on: false }).catch(() => undefined);
  }
  const request = () => {
    if (released || document.visibilityState !== 'visible') return;
    void navigator.wakeLock
      ?.request('screen')
      .then((l) => {
        if (released) void l.release();
        else lock = l;
      })
      .catch(() => undefined);
  };
  // The browser lets go when the page is hidden; take it again on return.
  document.addEventListener('visibilitychange', request);
  request();
  return () => {
    released = true;
    document.removeEventListener('visibilitychange', request);
    void lock?.release().catch(() => undefined);
  };
}
