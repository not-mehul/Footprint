// ============================================================
// The trip plan, stored side: kept in settings (on this phone only), a
// reminder at the time to be back by (the phone's own alarm, which posts
// a notification with the app closed), and "I'm back".
// The app also says it on opening once the time has passed, so the
// reminder never depends on a notification getting through.
// ============================================================

import type { TripPlan } from '../domain/settings';
import { formatClock } from '../domain/units';
import { Footprint } from '../platform/native';
import { app } from './app.svelte';
import { cheer } from './delight';
import { ui } from './ui.svelte';

function reminderWords(trip: TripPlan) {
  return { title: `You planned to be back by ${formatClock(trip.backBy)}`, text: `${trip.name}. If you’re fine, open Footprint and tap I’m back. If not, your position is ready to send.` };
}

export async function startTrip(trip: TripPlan): Promise<void> {
  await app.set({ trip });
  if (!trip.reminder) return;
  try {
    await Footprint.scheduleReminder({ at: trip.backBy, ...reminderWords(trip) });
  } catch {
    ui.notify('The reminder couldn’t be set on this phone; Footprint will still say it when opened.', 'info');
  }
}

export async function endTrip(): Promise<void> {
  const had = app.settings.trip;
  // Back safe: a small burst from the button that said so.
  if (had) cheer(document.getElementById('tripBack'), { count: 36, spread: 0.7 });
  ui.tripDue = false;
  await Footprint.cancelReminder().catch(() => undefined);
  await app.set({ trip: null });
  if (had) ui.notify('Glad you’re back.', 'success');
}

/** On opening or coming back to the app: a trip past its time says so. */
export function resumeTrip(): void {
  const trip = app.settings.trip;
  if (trip && Date.now() >= trip.backBy) ui.tripDue = true;
}
