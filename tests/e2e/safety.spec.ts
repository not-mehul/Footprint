import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { open } from './helpers';

const LOOP = fileURLToPath(new URL('./fixtures/loop.gpx', import.meta.url));

/** A small, plain PNG: no EXIF, so it goes where the track was when the file was made. */
function png(w: number, h: number, rgb: [number, number, number]): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function importAs(page: Page, as: 'route' | 'hike') {
  await page.click('#tab-routes');
  await page.setInputFiles('#routeFile', LOOP);
  if (as === 'hike') {
    await page.getByRole('button', { name: /An activity/ }).click();
    await page.getByRole('radiogroup', { name: 'Activity' }).getByRole('radio', { name: 'Hike' }).click();
  }
  await page.click('#keepImport');
}

test('photos are kept with an activity, shown, and removed', async ({ page, context }) => {
  await open(page, context);
  await importAs(page, 'hike');
  await expect(page.locator('.splits')).toBeVisible();

  await page.setInputFiles('#photoFile', [
    { name: 'one.png', mimeType: 'image/png', buffer: png(64, 48, [40, 120, 90]) },
    { name: 'two.png', mimeType: 'image/png', buffer: png(48, 64, [200, 140, 60]) },
  ]);
  await expect(page.getByText('2 photos kept.')).toBeVisible();
  await expect(page.locator('.photo-thumb')).toHaveCount(2);

  await page.locator('.photo-thumb').first().click();
  await expect(page.locator('.photo-view img')).toBeVisible();
  await page.click('#removePhoto');
  await expect(page.locator('.photo-thumb')).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.photo-thumb')).toHaveCount(2);
});

test('a trip plan is shared, stays until you are back, and warns once overdue', async ({ page, context }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { title?: string; text?: string; files: string[] }[] };
    w.shared = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true });
    Object.defineProperty(navigator, 'share', {
      value: async (d: ShareData) => {
        w.shared.push({ title: d.title, text: d.text, files: (d.files ?? []).map((f) => f.name) });
      },
    });
  });
  await open(page, context);
  await importAs(page, 'route');
  await page.click('#routeMore');
  await page.click('#planTrip');
  await expect(page.locator('#tripBackBy')).not.toHaveValue('');
  await page.click('#tripReminder');
  await page.click('#shareTrip');
  await expect(page.locator('#shareTrip')).toHaveCount(0);
  await page.click('#routeMore');
  await expect(page.locator('#planTrip')).toContainText('I’m back');
  await page.keyboard.press('Escape');
  await page.click('.screen-header-back');

  await expect(page.locator('#tripBanner')).toContainText('Out on');
  const shared = await page.evaluate(() => (window as unknown as { shared: { text: string; files: string[] }[] }).shared);
  expect(shared).toHaveLength(1);
  expect(shared[0]!.text).toMatch(/back by/);
  expect(shared[0]!.files.some((f) => f.endsWith('.gpx'))).toBe(true);

  // Past the time: on opening, it says so.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('footprint');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const store = req.result.transaction('settings', 'readwrite').objectStore('settings');
          const get = store.get('settings');
          get.onsuccess = () => {
            const row = get.result;
            row.value.trip.backBy = Date.now() - 60_000;
            const put = store.put(row);
            put.onsuccess = () => resolve();
            put.onerror = () => reject(put.error);
          };
        };
      }),
  );
  await page.reload();
  await expect(page.locator('#tripBanner')).toContainText('You planned to be back by');
  await page.click('#tripBack');
  await expect(page.locator('#tripBanner')).toHaveCount(0);
  await expect(page.getByText('Glad you’re back.')).toBeVisible();
});
