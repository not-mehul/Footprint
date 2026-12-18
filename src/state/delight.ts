// Footprint's moments of delight and its easter eggs (style.md §11.3). The
// animations come from dusk-dawn and respect reduced motion; the toast
// always says what happened, so nothing is only visual.

import { celebrate, createEggs, type CelebrateOptions } from 'dusk-dawn/expressive';
import type { Session } from '../domain/model';
import { formatDistance } from '../domain/units';
import { app } from './app.svelte';
import { ui } from './ui.svelte';

export const EGGS = ['konami', 'title', 'yeti', 'trail'] as const;
export type Egg = (typeof EGGS)[number];

const eggs = createEggs('footprint', EGGS);

/** Leaves, stones and summits, in the warm accents. */
export const TRAIL: CelebrateOptions = {
  shapes: ['triangle', 'cookie-6', 'soft-burst', 'gem', 'flower'],
  colours: ['--accent-bright', '--accent-amber', '--accent-sage', '--scale-2'],
};

/** An easter egg hatches: its toast, with the count the first time it's found. */
export function hatch(id: Egg, message: string): void {
  const { isNew, found, total } = eggs.find(id);
  ui.notify(isNew ? `${message} (${found} of ${total} found.)` : message, 'celebrate');
}

export const eggsFound = () => eggs.found().length;
export const eggsTotal = eggs.total;

export function cheer(origin?: Element | null, options: CelebrateOptions = {}): void {
  void celebrate({ ...TRAIL, origin: origin ?? undefined, ...options });
}

/**
 * A finished activity: a burst for the first one ever and for a new
 * longest or highest, and nothing for an ordinary day (delight is rare).
 */
export async function celebrateFinish(session: Session): Promise<void> {
  const others = app.sessions.filter((s) => s.id !== session.id && s.type === session.type);
  const units = app.settings.units;
  const kind = session.type === 'run' ? 'run' : 'hike';
  let message: string | null = null;
  if (app.sessions.length <= 1) message = `Your first ${kind}, kept. ${formatDistance(session.totalDistanceMeters, units)} to start with.`;
  else if (others.length >= 2 && session.totalDistanceMeters > Math.max(...others.map((s) => s.totalDistanceMeters)) && session.totalDistanceMeters > 1000)
    message = `Your longest ${kind} yet: ${formatDistance(session.totalDistanceMeters, units)}.`;
  else if (others.length >= 2 && session.elevationGainMeters > Math.max(...others.map((s) => s.elevationGainMeters)) && session.elevationGainMeters > 50)
    message = `Your biggest climb on a ${kind} yet.`;
  if (!message) return;
  // After the summary has slid in.
  await new Promise((r) => setTimeout(r, 450));
  cheer(document.querySelector('.hero-figure'), { count: 70 });
  ui.notify(message, 'celebrate');
}
