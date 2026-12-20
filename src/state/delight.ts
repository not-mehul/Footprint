// Footprint's moments of delight and its easter eggs (style.md §11.3). The
// animations come from dusk-dawn and respect reduced motion; the toast
// always says what happened, so nothing is only visual.

import { celebrate, createEggs, type CelebrateOptions } from 'dusk-dawn/expressive';
import { sessionPoints, setSessionBests } from '../db/store';
import type { Session } from '../domain/model';
import { bestsOf } from '../domain/record';
import { formatDistance, formatDuration } from '../domain/units';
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

const cheered = new WeakSet<object>();

/** Confetti for a moment (an alert, say) the first time it's seen, not again when its screen is reopened. */
export function cheerOnce(moment: object, origin?: Element | null, options: CelebrateOptions = {}): void {
  if (cheered.has(moment)) return;
  cheered.add(moment);
  cheer(origin, options);
}

/**
 * A new best 5 km or 10 km in a run just finished (worked out now, and kept
 * on it), against the runs that have one; words for the toast, or null.
 */
async function newBest(session: Session, others: readonly Session[]): Promise<string | null> {
  if (session.type !== 'run' || session.totalDistanceMeters < 5000) return null;
  const bests = bestsOf(await sessionPoints(session.id));
  await setSessionBests(session.id, bests);
  // Earlier runs not yet worked out (the record screen does it too), a few at most.
  const earlier = new Map(others.map((s) => [s.id, s.bests]));
  for (const s of others.filter((o) => o.type === 'run' && !o.bests && o.totalDistanceMeters >= 5000).slice(0, 20)) {
    const b = bestsOf(await sessionPoints(s.id));
    await setSessionBests(s.id, b);
    earlier.set(s.id, b);
  }
  for (const [key, words] of [['10000', '10 km'], ['5000', '5 km']] as const) {
    const mine = bests[key];
    const theirs = [...earlier.values()].map((b) => b?.[key]).filter((v): v is number => v !== undefined);
    if (mine !== undefined && theirs.length && mine < Math.min(...theirs)) return `A new best ${words}: ${formatDuration(mine)}.`;
  }
  return null;
}

/**
 * A finished activity: a burst for the first one ever, a new longest or
 * highest, or a new best 5 km or 10 km, and nothing for an ordinary day
 * (delight is rare).
 */
export async function celebrateFinish(session: Session): Promise<void> {
  const others = app.sessions.filter((s) => s.id !== session.id && s.type === session.type);
  const units = app.settings.units;
  const kind = session.type === 'run' ? 'run' : 'hike';
  let message: string | null;
  if (app.sessions.length <= 1) message = `Your first ${kind}, kept. ${formatDistance(session.totalDistanceMeters, units)} to start with.`;
  else if (others.length >= 2 && session.totalDistanceMeters > Math.max(...others.map((s) => s.totalDistanceMeters)) && session.totalDistanceMeters > 1000)
    message = `Your longest ${kind} yet: ${formatDistance(session.totalDistanceMeters, units)}.`;
  else if (others.length >= 2 && session.elevationGainMeters > Math.max(...others.map((s) => s.elevationGainMeters)) && session.elevationGainMeters > 50)
    message = `Your biggest climb on a ${kind} yet.`;
  else message = await newBest(session, others).catch(() => null);
  if (!message) return;
  // After the summary has slid in.
  await new Promise((r) => setTimeout(r, 450));
  cheer(document.querySelector('.hero-figure'), { count: 70 });
  ui.notify(message, 'celebrate');
}
