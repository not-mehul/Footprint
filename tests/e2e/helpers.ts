import { expect, type BrowserContext, type Page } from '@playwright/test';

/** No network for map tiles, terrain or fonts: the app must work without them. */
export async function offline(page: Page): Promise<void> {
  await page.route(/tiles\.openfreemap\.org|tiles\.maps\.eox\.at|elevation-tiles-prod|brouter\.de/, (route) => route.abort());
}

/** Opens the app in metric units, with location allowed at a point in the Cairngorms. */
export async function open(page: Page, context: BrowserContext): Promise<void> {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 57.12, longitude: -3.66, accuracy: 5 });
  await offline(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'language', { get: () => 'en-GB' });
  });
  await page.goto('/');
  await expect(page.locator('#tab-map')).toBeVisible();
}

/** Walks north-east from the start, a fix every 150 ms. */
export async function walk(page: Page, context: BrowserContext, steps: number, from = { lat: 57.12, lon: -3.66 }): Promise<void> {
  let { lat, lon } = from;
  for (let i = 0; i < steps; i++) {
    lat += 0.00002;
    lon += 0.00002;
    await context.setGeolocation({ latitude: lat, longitude: lon, accuracy: 5 });
    await page.waitForTimeout(150);
  }
}
