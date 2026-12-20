// Touch you can feel (style.md §11.4), through the shell's haptics.
// dusk-dawn decides when; this says how.

import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/** A choice made (a tab, a switch, an option): the lightest tick there is. */
export function selectTick(): void {
  void Haptics.selectionChanged().catch(() => undefined);
}

/** A light tap: a task done, a hold landing. */
export function tick(): void {
  void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined);
}

/** A milestone: a level, a badge, a boss beaten. */
export function successTick(): void {
  void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
}
