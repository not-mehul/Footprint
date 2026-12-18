// ============================================================
// The theme (style.md §2): System, Dusk or Dawn, painted on <html>, the
// system bars and the theme-color, with a `themechange` event so the
// map and charts redraw in the new palette (§10).
// ============================================================

import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import type { ThemeSetting } from '../domain/settings';

/** Read by the inline script in index.html, so the first paint has the right theme. */
const STORAGE_KEY = 'footprint.theme';

const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
let current: ThemeSetting = 'system';
let forceDark = false;

function resolved(setting: ThemeSetting): 'light' | 'dark' {
  if (forceDark) return 'dark';
  if (setting !== 'system') return setting;
  return media?.matches === false ? 'light' : 'dark';
}

function paint(): void {
  const theme = resolved(current);
  if (document.documentElement.dataset.theme === theme && document.documentElement.dataset.painted) return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.painted = '1';
  const surface = getComputedStyle(document.documentElement).getPropertyValue('--bg-grad-mid').trim();
  if (surface) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', surface);
  // DARK = light icons for dark backgrounds.
  void SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => undefined);
  dispatchEvent(new Event('themechange'));
}

media?.addEventListener('change', () => {
  if (current === 'system') paint();
});

export function applyTheme(setting: ThemeSetting): void {
  current = setting;
  try {
    localStorage.setItem(STORAGE_KEY, setting);
  } catch {
    // Private mode: the first paint falls back to the system theme.
  }
  paint();
}

/** Battery Saver keeps to Dusk: dark pixels cost an OLED screen least. */
export function setForceDark(on: boolean): void {
  if (forceDark === on) return;
  forceDark = on;
  paint();
}

/** A token's current value, for graphics drawn in script (style.md §10). */
export const token = (name: string, el: Element = document.documentElement) => getComputedStyle(el).getPropertyValue(name).trim();
