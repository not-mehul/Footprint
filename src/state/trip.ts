// ============================================================
// The trip plan, stored side: kept in settings (on this phone only), a
// reminder at the time to be back by (the phone's own alarm on Android;
// a notification while the page is open in a browser), and "I'm back".
// The app also says it on opening once the time has passed, so the
// reminder never depends on a notification getting through.
// ============================================================

import type { TripPlan } from '../domain/settings';
import { formatClock } from '../domain/units';
import { Footprint, isNative } from '../platform/native';
import { app } from './app.svelte';
import { ui } from './ui.svelte';

let webTimer: ReturnType<typeof setTimeout> | null = null;

function reminderWords(trip: TripPlan) {
  return { title: `You planned to be back by ${formatClock(trip.backBy)}`, text: `${trip.name}. If you’re fine, open Footprint and tap I’m back. If not, your position is ready to send.` };
}

function armWeb(trip: TripPlan) {
  if (webTimer) clearTimeout(webTimer);
  webTimer = null;
  const wait = trip.backBy - Date.now();
  // Timers past about 24 days overflow; a trip that long isn't one.
  if (!trip.reminder || wait <= 0 || wait > 2 ** 31 - 1) return;
  webTimer = setTimeout(() => {
    const w = reminderWords(trip);
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(w.title, { body: w.text, tag: 'footprint-trip' });
    ui.tripDue = true;
  }, wait);
}

export async function startTrip(trip: TripPlan): Promise<void> {
  await app.set({ trip });
  if (trip.reminder) {
    const w = reminderWords(trip);
    if (isNative()) {
      try {
        await Footprint.scheduleReminder({ at: trip.backBy, ...w });
      } catch {
        ui.notify('The reminder couldn’t be set on this phone; Footprint will still say it when opened.', 'info');
      }
    } else {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission().catch(() => 'denied');
      armWeb(trip);
    }
  }
}

export async function endTrip(): Promise<void> {
  const had = app.settings.trip;
  if (webTimer) clearTimeout(webTimer);
  webTimer = null;
  ui.tripDue = false;
  if (isNative()) await Footprint.cancelReminder().catch(() => undefined);
  await app.set({ trip: null });
  if (had) ui.notify('Glad you’re back.', 'success');
}

/** On opening: a trip past its time says so; one still to come gets its browser reminder again. */
export function resumeTrip(): void {
  const trip = app.settings.trip;
  if (!trip) return;
  if (Date.now() >= trip.backBy) ui.tripDue = true;
  else if (!isNative()) armWeb(trip);
}
