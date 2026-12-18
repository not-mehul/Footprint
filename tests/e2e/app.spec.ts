import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { open, walk } from './helpers';

const LOOP = fileURLToPath(new URL('./fixtures/loop.gpx', import.meta.url));

test('records a run and keeps it, with its summary', async ({ page, context }) => {
  await open(page, context);
  await page.click('#quickStart');
  await expect(page.locator('#liveDistance')).toBeVisible();
  await walk(page, context, 30);
  await expect(page.locator('#liveDistance')).not.toHaveText('0.00');
  await page.click('#pauseActivity');
  await page.click('#finishActivity');
  await expect(page.locator('.summary .hero-figure')).toBeVisible();
  await expect(page.getByText('Your first run, kept.', { exact: false })).toBeVisible();
  await page.click('.screen-header-back');
  await page.click('#tab-activities');
  await expect(page.locator('.activity-row')).toHaveCount(1);
});

test('going back keeps recording; the chip brings the live screen back', async ({ page, context }) => {
  await open(page, context);
  await page.click('#quickStart');
  await walk(page, context, 5);
  await page.click('.screen-header-back');
  await expect(page.locator('#recordingChip')).toBeVisible();
  await page.locator('#recordingChip .timer-chip-label').click();
  await expect(page.locator('#liveDistance')).toBeVisible();
  await page.click('.screen-header-actions [aria-label="More"]');
  await page.click('#discardActivity');
  await page.click('#confirmAction');
  await expect(page.getByText('Discarded.', { exact: false })).toBeVisible();
  await expect(page.locator('#recordingChip')).toHaveCount(0);
});

test('imports a GPX as a route, then as an activity', async ({ page, context }) => {
  await open(page, context);
  await page.click('#tab-routes');
  await expect(page.locator('#routesEmpty')).toBeVisible();
  await page.setInputFiles('#routeFile', LOOP);
  await expect(page.getByText('1 pin · with times')).toBeVisible();
  await page.click('#keepImport');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Cairn loop');
  await expect(page.locator('#followRoute')).toBeVisible();
  await page.click('.screen-header-back');
  await expect(page.locator('.route-row')).toHaveCount(1);

  await page.setInputFiles('#routeFile', LOOP);
  await page.getByRole('button', { name: /An activity/ }).click();
  await page.click('#keepImport');
  await expect(page.locator('.splits tbody tr')).toHaveCount(7);
  await expect(page.locator('.pin-list')).toContainText('Spring');
});

test('deleting an activity can be undone', async ({ page, context }) => {
  await open(page, context);
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', LOOP);
  await page.getByRole('button', { name: /An activity/ }).click();
  await page.click('#keepImport');
  await page.click('#activityMore');
  await page.click('#deleteActivity');
  await expect(page.getByText('Deleted “Cairn loop”.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.click('#tab-activities');
  await expect(page.locator('.activity-row')).toHaveCount(1);
});

test('plans a freehand route and saves it', async ({ page, context }) => {
  await open(page, context);
  await page.click('#tab-routes');
  await page.click('#addRoute');
  await page.click('#choosePlan');
  await page.click('#modeFree');
  const box = (await page.locator('.planner-map').boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.6);
  await expect(page.locator('#planDistance')).not.toHaveText(/^0\.00/);
  await page.click('#savePlan');
  await page.fill('#planName', 'Ridge line');
  await page.click('#confirmSavePlan');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Ridge line');
});

test('settings change the units and the theme', async ({ page, context }) => {
  await open(page, context);
  await page.click('#openSettings');
  await page.getByRole('radio', { name: 'mi, ft' }).click();
  await page.getByRole('radio', { name: 'Dawn' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.click('#settingsBack');
  await page.click('#tab-activities');
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', LOOP);
  await expect(page.getByText(/4\.2\d mi/)).toBeVisible();
});

test('the offline section frames an area and sizes it', async ({ page, context }) => {
  await open(page, context);
  await page.click('#tab-maps');
  await expect(page.locator('#mapsEmpty')).toBeVisible();
  await page.click('#addMap');
  await page.click('#chooseArea');
  await expect(page.locator('#areaSize')).toContainText(/MB|KB|GB/);
});
