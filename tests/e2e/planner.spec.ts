import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { open } from './helpers';

async function planner(page: Page) {
  await page.click('#tab-routes');
  await page.click('#addRoute');
  await page.click('#choosePlan');
  await page.click('#modeFree');
  // Taps wait until the map has framed where you are (a tap before then lands on the whole world).
  await expect(page.locator('.planner-map[data-framed]')).toBeAttached();
  await page.waitForTimeout(300);
  const box = (await page.locator('.planner-map').boundingBox())!;
  return (fx: number, fy: number) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy });
}

/** The map draws a change a moment later; a tap on a line or point waits for it. */
async function settle(page: Page, points?: number) {
  if (points !== undefined) await expect(page.locator(`.planner-map[data-points="${points}"]`)).toBeAttached();
  await page.waitForTimeout(300);
}

const km = async (page: Page) => Number((await page.locator('#planDistance').textContent())!.trim().split(' ')[0]);

test('the planner edits: insert, move, remove, the tools, undo', async ({ page, context }) => {
  await open(page, context);
  const at = await planner(page);
  for (const [x, y] of [[0.25, 0.3], [0.5, 0.3], [0.75, 0.3]] as const) {
    const p = at(x, y);
    await page.mouse.click(p.x, p.y);
  }
  await expect(page.locator('#planEstimate')).toHaveText(/min (run|hike)/);
  const straight = await km(page);
  expect(straight).toBeGreaterThan(0);

  // A tap on the line adds a point there, and opens its card.
  await settle(page, 3);
  let p = at(0.375, 0.3);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#pointCard')).toContainText('Point 2 of 4');
  expect(await km(page)).toBeCloseTo(straight, 2);

  // Dragging it off the line makes the route longer.
  await settle(page, 4);
  await page.click('#pointCard [aria-label="Close"]');
  await expect(page.locator('#pointCard')).toHaveCount(0);
  await settle(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 40, { steps: 5 });
  await page.mouse.move(p.x, p.y + 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => km(page)).toBeGreaterThan(straight);

  // Undo puts it back; a tap on a point and Remove takes it away.
  await page.click('#undoPlan');
  await expect.poll(() => km(page)).toBeCloseTo(straight, 2);
  await settle(page);
  p = at(0.375, 0.3);
  await page.mouse.click(p.x, p.y);
  await expect(page.locator('#pointCard')).toContainText('Point 2 of 4');
  await page.click('#removePoint');
  await expect(page.locator('#pointCard')).toHaveCount(0);
  expect(await km(page)).toBeCloseTo(straight, 2);

  // Out and back doubles it; closing the loop of a straight line adds the way home.
  await page.click('#planTools');
  await page.click('#outAndBack');
  await expect.poll(() => km(page)).toBeCloseTo(straight * 2, 1);
  await page.click('#undoPlan');
  await page.click('#planTools');
  await page.click('#closeLoop');
  await expect.poll(() => km(page)).toBeCloseTo(straight * 2, 1);
  await page.click('#undoPlan');
  await expect.poll(() => km(page)).toBeCloseTo(straight, 2);
});

test('a pin added while planning is kept with the route', async ({ page, context }) => {
  await open(page, context);
  const at = await planner(page);
  for (const [x, y] of [[0.3, 0.3], [0.7, 0.6]] as const) await page.mouse.click(at(x, y).x, at(x, y).y);
  await page.click('#planTools');
  await page.click('#addPlanPin');
  await expect(page.locator('#pinHint')).toBeVisible();
  await page.mouse.click(at(0.5, 0.7).x, at(0.5, 0.7).y);
  await page.click('.kind-option[data-category="water"]');
  await page.fill('#planPinName', 'Burn');
  await page.click('#keepPlanPin');
  await page.click('#savePlan');
  await page.fill('#planName', 'With water');
  await page.click('#confirmSavePlan');
  await expect(page.locator('h1.screen-header-title')).toHaveText('With water');
  await expect(page.locator('.map-pin[aria-label="Water: Burn"]')).toBeVisible();
  // Back in the planner, the pin is the route's own.
  await page.click('#routeMore');
  await page.click('#editRoute');
  await expect(page.locator('.map-pin[aria-label="Water: Burn"]')).toBeVisible();
});

test('an imported route opens in the planner as points to edit', async ({ page, context }) => {
  await open(page, context);
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', fileURLToPath(new URL('./fixtures/loop.gpx', import.meta.url)));
  await page.click('#keepImport');
  await page.click('#routeMore');
  await page.click('#editRoute');
  await expect(page.locator('h1.screen-header-title')).toHaveText('Edit Cairn loop');
  await expect.poll(() => km(page)).toBeGreaterThan(6);
  const before = await km(page);
  await page.click('#planTools');
  await page.click('#reversePlan');
  expect(await km(page)).toBeCloseTo(before, 1);
  await page.click('#savePlan');
  await page.click('#confirmSavePlan');
  await expect(page.getByText('Saved “Cairn loop”.')).toBeVisible();
});
