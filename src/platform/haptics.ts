// Touch you can feel (style.md §11.4), through the shell's haptics on Android
// and the web's vibrate elsewhere. dusk-dawn decides when; this says how.

import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

type Vibrating = Navigator & { vibrate?: (pattern: number | number[]) => boolean };
const native = () => Capacitor.isNativePlatform();
const vibrate = (pattern: number | number[]) => (navigator as Vibrating).vibrate?.(pattern);

/** A choice made (a tab, a switch, an option): the lightest tick there is. */
export function selectTick(): void {
  if (native()) void Haptics.selectionChanged().catch(() => undefined);
  else vibrate(4);
}

/** A light tap: a task done, a hold landing. */
export function tick(): void {
  if (native()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
  else vibrate(8);
}

/** A milestone: a level, a badge, a boss beaten. */
export function successTick(): void {
  if (native()) void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
  else vibrate([10, 60, 18]);
}
