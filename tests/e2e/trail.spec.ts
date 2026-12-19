import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { offline, open, walk } from './helpers';

// On the trail: the live controls fit on a phone without scrolling, the map
// says when it has nothing saved, a first run finds the walker, and a pin
// takes one tap.

async function onScreen(page: Page, el: Locator) {
  const box = await el.boundingBox();
  const view = page.viewportSize()!;
  expect(box, 'drawn').not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(view.height);
}

for (const type of ['run', 'hike'] as const) {
  test(`every live control is on screen without scrolling, ${type}`, async ({ page, context }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await open(page, context);
    if (type === 'hike') {
      await page.locator('#quickStart').hover();
      await page.mouse.down();
      await page.waitForTimeout(800);
      await page.mouse.up();
      await page.getByRole('button', { name: /^Hike/ }).click();
      await page.click('#startRecording');
    } else {
      await page.click('#quickStart');
    }
    await expect(page.locator('#liveDistance')).toBeVisible();
    await walk(page, context, 8);
    await expect(page.locator('#liveGps')).toContainText('±');
    for (const id of ['#dropPin', '#pauseActivity', '#liveDistance', '#liveTime']) await onScreen(page, page.locator(id));
    await page.click('#pauseActivity');
    for (const id of ['#finishActivity', '#resumeActivity', '#dropPin']) await onScreen(page, page.locator(id));
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
  });
}

test('a pin takes one tap on the live screen, with Edit to say more', async ({ page, context }) => {
  await open(page, context);
  await page.click('#quickStart');
  await walk(page, context, 6);
  await page.click('#dropPin');
  await expect(page.getByText(/Pinned “Pin at/)).toBeVisible();
  await expect(page.locator('.map-pin')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('#pinName')).toBeInViewport();
  await page.click('[data-category="water"]');
  await page.fill('#pinName', 'Spring');
  await page.click('#savePin');
  await expect(page.locator('.map-pin.is-water')).toHaveCount(1);
});

test('a first run with location allowed opens where the walker is', async ({ page, context }) => {
  await open(page, context);
  await expect(page.locator('[aria-label="Show where I am"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#mapWelcome')).toHaveCount(0);
  await expect(page.locator('.map-crosshair')).toHaveCount(0);
});

test('a first run without location offers to find it', async ({ page }) => {
  await offline(page);
  await page.goto('/');
  await expect(page.locator('#mapWelcome')).toBeVisible();
  await expect(page.locator('#showMe')).toBeVisible();
});

test('the map says when there is no map saved here', async ({ page, context }) => {
  await open(page, context);
  // Online, with no tiles to be had: it offers to download the area.
  await expect(page.locator('button#mapBlank')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#mapBlank')).toContainText('No map saved here');
  // The phone loses its signal (the app's own files stay to hand, as they're on the phone).
  await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  // Offline, it says what still works and when to download.
  await page.click('#tab-activities');
  await page.click('#tab-map');
  await expect(page.locator('p#mapBlank')).toContainText('next time there’s a signal', { timeout: 15_000 });
  await page.click('#mapBlank');
  await expect(page.locator('#areaName')).toHaveCount(0);
});

test('dropping a pin on the map shows the cross only while placing', async ({ page, context }) => {
  await open(page, context);
  await expect(page.locator('.map-crosshair')).toHaveCount(0);
  await page.click('#placePin');
  await expect(page.locator('.map-crosshair')).toBeVisible();
  await page.click('#dropHere');
  await expect(page.locator('#pinName')).toBeVisible();
  await expect(page.locator('.map-crosshair')).toHaveCount(0);
});

// Following a route: the way to its start, then the loop walked the other way round.
const LOOP = new URL('./fixtures/loop.gpx', import.meta.url);

async function importLoop(page: Page) {
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', fileURLToPath(LOOP));
  await page.click('#keepImport');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop');
}

function loopPoints(): { lat: number; lon: number }[] {
  const gpx = readFileSync(LOOP, 'utf8');
  return [...gpx.matchAll(/<trkpt lat="([\d.-]+)" lon="([\d.-]+)"/g)].map((m) => ({ lat: Number(m[1]), lon: Number(m[2]) }));
}

test('following a route shows the way to its start, and works walked the other way', async ({ page, context }) => {
  test.setTimeout(60_000);
  await open(page, context);
  await importLoop(page);
  await page.click('#followRoute');
  await expect(page.locator('#liveDistance')).toBeVisible();
  // In the middle of the loop, about a kilometre from its start, to the east.
  await walk(page, context, 2);
  await expect(page.locator('#approach')).toContainText(/Route start 1\.\d km east/);
  await expect(page.locator('#guideBanner')).toHaveCount(0);

  const back = loopPoints().reverse();
  const said: string[] = [];
  for (const [i, p] of back.entries()) {
    await context.setGeolocation({ latitude: p.lat, longitude: p.lon, accuracy: 5 });
    await page.waitForTimeout(120);
    const banner = page.locator('#guideBanner .notice-title');
    // The banner can go between asking whether it's there and reading it.
    const text = (await banner.textContent({ timeout: 100 }).catch(() => null))?.trim();
    if (text && said[said.length - 1] !== text) said.push(text);
    if (i === 20) await expect(page.locator('.live-chart .elevation-chart.has-done')).toBeVisible();
  }
  expect(said[0]).toBe('On the route');
  expect(said.filter((t) => t === 'You’ve arrived')).toHaveLength(1);
  expect(said[said.length - 1]).toBe('You’ve arrived');
  expect(said).not.toContain('Off the route');
});

test('a route can be turned round', async ({ page, context }) => {
  await open(page, context);
  await importLoop(page);
  await page.click('#routeMore');
  await page.click('#reverseRoute');
  await expect(page.getByText('“Cairn loop” now runs the other way.')).toBeVisible();
});

test('a route says what it is like, and its profile can be read along', async ({ page, context }) => {
  await open(page, context);
  await importLoop(page);
  await expect(page.locator('#routeType')).toHaveText('Loop');
  await expect(page.locator('#difficulty')).toHaveText(/Easy|Moderate|Hard/);
  await expect(page.locator('.difficulty-rule')).toContainText('Shenandoah');
  await expect(page.locator('#steepest')).toContainText('%');
  // No map on the phone, so the ground can't be read yet, and it says how to fix that.
  await expect(page.locator('#trailFacts')).toContainText('Download the map along it');
  const chart = page.locator('.chart-panel .elevation-chart');
  // The page can still be settling as the facts come in, so the pointer goes again until it lands.
  await expect(async () => {
    await chart.scrollIntoViewIfNeeded();
    const box = (await chart.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 1);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.chart-readout')).toContainText(/km · \d+ m/, { timeout: 1000 });
  }).toPass({ timeout: 10_000 });
});

test('the map offers satellite and its own layers', async ({ page, context }) => {
  await open(page, context);
  await page.click('[aria-label="Map layers"]');
  await page.click('#base-satellite');
  await expect(page.locator('#base-satellite')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.modal-card')).toContainText('Sentinel-2');
  for (const id of ['#layerPois', '#layerRoutes', '#layerHeat']) await expect(page.locator(id)).toBeAttached();
});

test('the live screen gives a grid reference to share', async ({ page, context }) => {
  await open(page, context);
  await page.click('#quickStart');
  await expect(page.locator('#liveDistance')).toBeVisible();
  await walk(page, context, 2);
  await page.click('.screen-header-actions [aria-label="More"]');
  await page.click('#myPosition');
  await expect(page.locator('#coord-latlon')).toContainText('° N');
  await expect(page.locator('#coord-osgrid')).toHaveText(/^N[HJ] \d{5} \d{5}$/);
  await expect(page.locator('#coord-utm')).toHaveText(/^30V \d+ \d+$/);
  await expect(page.locator('#textLocation')).toHaveAttribute('href', /^sms:/);
});
