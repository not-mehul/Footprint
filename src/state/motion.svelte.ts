// ============================================================
// Footprint's motion, beyond what dusk-dawn plays by itself (style.md §11):
// lists that settle in the first time they're seen, flourishes that answer
// something happening, and lines that trace themselves. Every one has a job
// (it answers a touch, shows where something went, or marks a moment), and
// none plays under reduced motion.
// ============================================================

import { play, prefersReducedMotion } from 'dusk-dawn/expressive';

export const moving = (): boolean => !prefersReducedMotion();

// Plain on purpose: which lists have been shown is bookkeeping, not state to react to.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const seen = new Set<string>();

/**
 * True for a while the first time a list is shown in this run of the app,
 * then false for good, so it settles in once (§11.2: never again on coming
 * back to it, and not each time a filter changes).
 */
export function arrival(key: string, ms = 1600): { readonly on: boolean } {
  const first = !seen.has(key) && moving();
  seen.add(key);
  const state = $state({ on: first });
  if (first) setTimeout(() => (state.on = false), ms);
  return state;
}

type Flourish = Parameters<typeof play>[1];

/**
 * Plays a flourish when the element appears, and again whenever `key`
 * changes: `use:flourish={{ name: 'wiggle', key: alert.type }}`.
 */
export function flourish(node: HTMLElement, params: { name: Flourish; key?: unknown }) {
  let key = params.key;
  play(node, params.name);
  return {
    update(next: { name: Flourish; key?: unknown }) {
      if (next.key === key) return;
      key = next.key;
      play(node, next.name);
    },
  };
}

/** A flourish on the element with this id, if it's on screen. */
export function playOn(id: string, name: Flourish): void {
  play(document.getElementById(id), name);
}
