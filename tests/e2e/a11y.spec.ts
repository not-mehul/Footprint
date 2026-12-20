import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { open } from './helpers';

// axe finds no WCAG 2.1 A/AA problems on each section and Settings, in both
// palettes, and nothing is wider than the phone screen.

async function axe(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.maplibregl-canvas').analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    where,
  ).toEqual([]);
  const over = await page.evaluate(() => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth);
  expect(over, where).toBeLessThanOrEqual(1);
}

for (const scheme of ['dark', 'light'] as const) {
  test(`every section passes axe in ${scheme === 'dark' ? 'Dusk' : 'Dawn'}`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page, context);
    for (const tab of ['#tab-map', '#tab-activities', '#tab-routes', '#tab-maps']) {
      await page.click(tab);
      await page.waitForTimeout(300);
      await axe(page, tab);
    }
    await page.click('#openSettings');
    await axe(page, 'settings');
  });
}

for (const scheme of ['dark', 'light'] as const) {
  test(`finding a trail passes axe in ${scheme === 'dark' ? 'Dusk' : 'Dawn'}`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page, context);
    await page.click('#findTrail');
    await expect(page.locator('#discoverOptIn')).toBeVisible();
    await axe(page, 'discover');
    await page.fill('#placeSearch', 'Aviemore');
    await expect(page.locator('#placeResults .menu-row').first()).toBeVisible({ timeout: 15_000 });
    await axe(page, 'place results');
  });
}

for (const scheme of ['dark', 'light'] as const) {
  test(`the planner passes axe in ${scheme === 'dark' ? 'Dusk' : 'Dawn'}`, async ({ page, context }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await open(page, context);
    await page.click('#tab-routes');
    await page.click('#addRoute');
    await page.click('#choosePlan');
    await page.click('#modeFree');
    await expect(page.locator('.planner-map[data-framed]')).toBeAttached();
    await page.waitForTimeout(300);
    const box = (await page.locator('.planner-map').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
    await expect(page.locator('.planner-map[data-points="2"]')).toBeAttached();
    // The second point, once the map has drawn it; a busy machine can take a moment.
    await expect(async () => {
      await page.waitForTimeout(300);
      await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
      await expect(page.locator('#pointCard')).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 10_000 });
    await axe(page, 'planner, a point');
    await page.click('#planTools');
    await axe(page, 'planner tools');
  });
}
