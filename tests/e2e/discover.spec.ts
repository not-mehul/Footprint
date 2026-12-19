import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { open } from './helpers';

// Finding a trail: places from the phone with no network, then, once
// allowed, waymarked trails in view and their forecast, all from the
// services' recorded answers.

const relation = readFileSync(new URL('./fixtures/waymarked-relation.json', import.meta.url), 'utf8');

async function mockServices(page: Page): Promise<string[]> {
  const asked: string[] = [];
  await page.route(/waymarkedtrails\.org\/api\/v1\/list\/by_area/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { results: [{ type: 'relation', id: 13635494, name: 'Aviemore Orbital', group: 'LOC' }, { type: 'relation', id: 1026251, name: 'Speyside Way', group: 'NAT' }] } });
  });
  await page.route(/waymarkedtrails\.org\/api\/v1\/list\/search/, (route) => route.fulfill({ json: { results: [] } }));
  await page.route(/waymarkedtrails\.org\/api\/v1\/details\/relation\/13635494/, (route) => route.fulfill({ body: relation, contentType: 'application/json' }));
  await page.route(/photon\.komoot\.io/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ json: { features: [] } });
  });
  await page.route(/api\.open-meteo\.com/, (route) => {
    asked.push(route.request().url());
    const day = (code: number) => ({ time: ['2026-12-19', '2026-12-20', '2026-12-21'], weather_code: [code, 61, 0], temperature_2m_max: [5, 4, 7], temperature_2m_min: [0, -1, 2], precipitation_probability_max: [20, 80, 5], wind_speed_10m_max: [20, 30, 10], wind_gusts_10m_max: [35, 60, 20] });
    return route.fulfill({ json: { elevation: 220, daily: day(3) } });
  });
  return asked;
}

test('places are found on the phone, with nothing sent', async ({ page, context }) => {
  await open(page, context);
  const asked = await mockServices(page);
  await page.click('#findTrail');
  await expect(page.locator('#discoverOptIn')).toBeVisible();
  await page.fill('#placeSearch', 'Aviemore');
  await expect(page.locator('#placeResults')).toContainText('Aviemore', { timeout: 15_000 });
  await page.locator('#placeResults .menu-row').first().click();
  await expect(page.locator('#placeSearch')).toHaveValue('');
  expect(asked).toEqual([]);
});

test('once allowed, the trails in view open, and one can be kept', async ({ page, context }) => {
  await open(page, context);
  const asked = await mockServices(page);
  await page.click('#findTrail');
  await page.click('#allowDiscovery');
  await expect(page.locator('#trailList')).toContainText('Aviemore Orbital');
  await expect(page.locator('#trailList')).toContainText('National route');
  // Only the map area went: a box of four numbers.
  expect(asked[0]).toMatch(/bbox=-?\d+,-?\d+,-?\d+,-?\d+&limit=40$/);

  await page.locator('#trailList .menu-row', { hasText: 'Aviemore Orbital' }).click();
  await expect(page.locator('h1.screen-header-title')).toHaveText('Aviemore Orbital');
  await expect(page.locator('#routeType')).toBeVisible();
  await expect(page.locator('.summary')).toContainText('Waymarked Trails');

  await page.click('#allowWeather');
  await expect(page.locator('#weather')).toContainText('Today');
  await expect(page.locator('#weather')).toContainText('Overcast');
  await expect(page.locator('#weather')).toContainText('Open-Meteo');
  const weatherUrl = asked.find((u) => u.includes('open-meteo'))!;
  // Rounded to two places.
  expect(weatherUrl).toMatch(/latitude=\d+\.\d{2}(&|,)/);

  await page.click('#saveTrail');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Aviemore Orbital');
  await expect(page.locator('#followRoute')).toBeVisible();
  // Back goes to the trails, not to the preview the saved route replaced.
  await page.click('.screen-header [aria-label="Back"]');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Find a trail');
});
