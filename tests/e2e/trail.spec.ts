import { expect, test, type Locator, type Page } from '@playwright/test';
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
  await expect(page.locator('.screen-header-title')).toHaveCount(0);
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
