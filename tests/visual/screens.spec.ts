import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { open, walk } from '../e2e/helpers';

// Every screen and overlay, in Dusk and Dawn: the first run, the live
// screen and a pin, a summary and its menu, the lists, a route and its
// menu, the import sheet, the planner, the offline section, framing an
// area, and Settings. Activities and routes come from the same GPX file, so
// their figures are fixed; what changes with the clock (dates, a running
// timer) is masked.

const HIDE = 'tests/visual/hide.css';
const LOOP = fileURLToPath(new URL('../e2e/fixtures/loop.gpx', import.meta.url));

function moving(page: Page): Locator[] {
  return [page.locator('.eyebrow'), page.locator('.row-date'), page.locator('[data-clock]'), page.locator('.timer-chip-time')];
}

async function snap(page: Page, name: string, opts: { fullPage?: boolean } = {}) {
  await page.waitForTimeout(400);
  await expect(page).toHaveScreenshot(`${name}.png`, { stylePath: HIDE, mask: moving(page), fullPage: opts.fullPage ?? false });
}

async function start(page: Page, context: Parameters<typeof open>[1], scheme: 'dark' | 'light') {
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await open(page, context);
}

async function importAs(page: Page, as: 'route' | 'activity') {
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', LOOP);
  if (as === 'activity') await page.getByRole('button', { name: /An activity/ }).click();
  await page.click('#keepImport');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop');
}

for (const scheme of ['dark', 'light'] as const) {
  const name = (s: string) => `${scheme}-${s}`;

  test(`first run, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await snap(page, name('map'));
    await page.click('#placePin');
    await snap(page, name('map-placing'));
    await page.click('#placePin');
    await page.click('#tab-activities');
    await snap(page, name('activities-empty'));
    await page.click('#tab-routes');
    await snap(page, name('routes-empty'));
    await page.click('#tab-maps');
    await snap(page, name('offline-empty'));
    await page.click('#openSettings');
    await snap(page, name('settings'));
  });

  test(`recording, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await page.click('#quickStart');
    await expect(page.locator('#liveDistance')).toBeVisible();
    await walk(page, context, 24);
    await snap(page, name('live'));
    await page.click('#pauseActivity');
    await snap(page, name('live-paused'));
    await page.click('#dropPin');
    // The toast is hidden in these pictures, so its Edit is pressed directly.
    await page.getByRole('button', { name: 'Edit' }).dispatchEvent('click');
    await snap(page, name('pin-sheet'));
  });

  test(`an activity, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await importAs(page, 'activity');
    await snap(page, name('summary'));
    await snap(page, name('summary-full'), { fullPage: true });
    await page.click('#activityMore');
    await snap(page, name('activity-menu'));
    await page.keyboard.press('Escape');
    await page.click('.screen-header-back');
    await page.click('#tab-activities');
    await snap(page, name('activities'));
  });

  test(`a route, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await page.click('#tab-routes');
    await page.setInputFiles('#routeFile', LOOP);
    await snap(page, name('import-sheet'));
    await page.click('#keepImport');
    await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop');
    await snap(page, name('route'));
    await page.click('#routeMore');
    await snap(page, name('route-menu'));
    await page.keyboard.press('Escape');
    await page.click('.screen-header-back');
    await snap(page, name('routes'));
    await page.click('#addRoute');
    await snap(page, name('route-choices'));
    await page.click('#choosePlan');
    await snap(page, name('planner'));
  });

  test(`following a route, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await page.click('#tab-routes');
    await page.setInputFiles('#routeFile', LOOP);
    await page.click('#keepImport');
    await page.click('#followRoute');
    await expect(page.locator('#liveDistance')).toBeVisible();
    await walk(page, context, 2);
    await expect(page.locator('#approach')).toBeVisible();
    await snap(page, name('live-approach'));
    const gpx = readFileSync(LOOP, 'utf8');
    const pts = [...gpx.matchAll(/<trkpt lat="([\d.-]+)" lon="([\d.-]+)"/g)].slice(0, 30);
    for (const m of pts) {
      await context.setGeolocation({ latitude: Number(m[1]), longitude: Number(m[2]), accuracy: 5 });
      await page.waitForTimeout(120);
    }
    await expect(page.locator('.live-chart .has-done')).toBeVisible();
    await page.waitForTimeout(8500);
    await snap(page, name('live-following'));
  });

  test(`first run without location, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.route(/tiles\.openfreemap\.org|elevation-tiles-prod|brouter\.de/, (route) => route.abort());
    await page.goto('/');
    await expect(page.locator('#mapWelcome')).toBeVisible();
    await snap(page, name('map-welcome'));
  });

  test(`offline maps, ${scheme}`, async ({ page, context }) => {
    await start(page, context, scheme);
    await page.click('#tab-maps');
    await page.click('#addMap');
    await snap(page, name('map-choices'));
    await page.click('#chooseArea');
    await snap(page, name('area'));
  });
}

// A tablet held sideways: the summary and the route sit in two columns,
// the map beside the figures. Dusk only; the layout is the same in Dawn.
test.describe('tablet', () => {
  test.use({ viewport: { width: 900, height: 1200 } });

  test('a summary and a route, two columns', async ({ page, context }) => {
    await start(page, context, 'dark');
    await importAs(page, 'activity');
    await snap(page, 'tablet-summary');
    await page.click('.screen-header-back');
    await importAs(page, 'route');
    await snap(page, 'tablet-route');
  });
});
