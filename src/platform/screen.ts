// Keeping the screen on while the live screen is open, when asked to
// (Settings): the plugin sets the window's flag, and clears it the moment
// the screen closes.

import { Footprint } from './native';

export function keepAwake(): () => void {
  void Footprint.keepScreenOn({ on: true }).catch(() => undefined);
  return () => void Footprint.keepScreenOn({ on: false }).catch(() => undefined);
}
