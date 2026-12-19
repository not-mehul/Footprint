import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { open } from './helpers';

const LOOP = fileURLToPath(new URL('./fixtures/loop.gpx', import.meta.url));

async function importAs(page: Page, as: 'route' | 'hike' | 'run') {
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', LOOP);
  if (as !== 'route') {
    await page.getByRole('button', { name: /An activity/ }).click();
    await page.getByRole('radiogroup', { name: 'Activity' }).getByRole('radio', { name: as === 'run' ? 'Run' : 'Hike' }).click();
  }
  await page.click('#keepImport');
}

/** The hero distance once its count-up has settled. */
async function hero(page: Page): Promise<number> {
  let prev = NaN;
  for (let i = 0; i < 60; i++) {
    const v = await km(page, '.hero-figure');
    if (v === prev && v > 0) return v;
    prev = v;
    await page.waitForTimeout(150);
  }
  return prev;
}

const back = (page: Page) => page.click('.screen-header-back');
const km = async (page: Page, sel: string) => Number(((await page.locator(sel).first().textContent()) ?? '').match(/[\d.]+/)?.[0] ?? NaN);

test('an activity can change type, and be trimmed, split and joined', async ({ page, context }) => {
  await open(page, context);
  await importAs(page, 'hike');
  await expect(page.locator('.splits')).toBeVisible();
  const whole = await hero(page);
  expect(whole).toBeGreaterThan(6);

  await page.click('#activityMore');
  await page.click('#editActivity');
  await page.click('#typeRun');
  await page.click('#saveActivityEdit');
  await expect(page.locator('.stat-tile').filter({ hasText: 'Pace' })).toBeVisible();

  // Trim: the first and last tenth go.
  await page.click('#activityMore');
  await page.click('#trimActivity');
  const max = Number(await page.locator('#trimTo').getAttribute('max'));
  await page.locator('#trimFrom').fill(String(Math.round(max * 0.1)));
  await page.locator('#trimTo').fill(String(Math.round(max * 0.9)));
  await page.click('#saveCut');
  await expect(page.getByText(/^Trimmed/)).toBeVisible();
  await page.waitForTimeout(300);
  const trimmed = await hero(page);
  expect(trimmed).toBeLessThan(whole * 0.95);

  // Split in two, then join them again.
  await page.click('#activityMore');
  await page.click('#splitActivity');
  await page.click('#saveCut');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop (2)');
  await back(page);
  await page.click('#tab-activities');
  await expect(page.locator('.activity-row')).toHaveCount(2);
  await page.locator('.activity-row').first().click();
  await page.click('#activityMore');
  await page.click('#joinActivity');
  await page.locator('#joinChoices .menu-row').first().click();
  await expect(page.getByText(/^Joined/)).toBeVisible();
  await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop (1)');
  await page.waitForTimeout(300);
  expect(await hero(page)).toBeCloseTo(trimmed, 1);
  await back(page);
  await expect(page.locator('.activity-row')).toHaveCount(1);
});

test('your record has the year, the months and the bests', async ({ page, context }) => {
  await open(page, context);
  await importAs(page, 'run');
  await back(page);
  await page.click('#tab-activities');
  await page.click('#openRecord');
  await page.click('#allTime');
  await expect(page.locator('#recordCount')).toHaveText('1');
  await expect(page.locator('.bars-col').first()).toBeVisible();
  await expect(page.locator('#records')).toContainText('Longest');
  // The loop is over 5 km, so a fastest 5 km is worked out; 10 km stays to be set.
  await expect(page.locator('[data-best="5000"]')).toContainText(/\d+:\d\d/);
  await expect(page.locator('[data-best="10000"]')).toContainText('A run of 10 km or more sets it.');
});

test('routes go in lists, and count the times they were done', async ({ page, context }) => {
  await open(page, context);
  await importAs(page, 'route');
  await page.click('#favouriteRoute');
  await expect(page.locator('#favouriteRoute')).toHaveAttribute('aria-pressed', 'true');
  await page.click('#routeMore');
  await page.click('#routeLists');
  await page.fill('#newListName', 'Scotland');
  await page.click('#addNewList');
  await expect(page.locator('.list-checks .menu-row')).toHaveCount(3);
  await expect(page.locator('.list-checks input').nth(2)).toBeChecked();
  await page.click('.modal-card [aria-label="Close"]');
  await back(page);

  await page.click('[data-list="favourite"]');
  await expect(page.locator('.route-row')).toHaveCount(1);
  await page.click('[data-list="want"]');
  await expect(page.locator('#listEmpty')).toBeVisible();
  await page.getByRole('radio', { name: 'Scotland' }).click();
  await expect(page.locator('.route-row')).toHaveCount(1);
  await page.click('[data-list="all"]');

  // The same walk kept as an activity is offered as a time on the route.
  await importAs(page, 'hike');
  await back(page);
  await page.click('#tab-activities');
  await page.click('#tab-routes');
  await page.locator('.route-row').first().click();
  await expect(page.locator('.route-offer')).toBeVisible();
  await page.locator('.route-offer .btn').click();
  await expect(page.locator('#routeTimes .menu-row')).toHaveCount(1);
});
