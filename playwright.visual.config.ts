import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

// Screenshot tests: every screen and overlay in Dusk and Dawn, compared with
// the pictures in tests/visual/screens.spec.ts-snapshots. Run them before and
// after a change to the look (npm run test:visual), and accept a deliberate
// change with npm run test:visual:update. They aren't part of CI: a Chromium
// build other than the one that made the pictures draws text a pixel apart.
// Map tiles are cut off, so each map draws its land colour and Footprint's
// own lines and markers, which is what these pictures are for.
export default defineConfig({
  ...base,
  testDir: 'tests/visual',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.0015, animations: 'disabled', caret: 'hide' } },
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}{ext}',
  use: {
    ...base.use,
    ...devices['Pixel 7'],
    // One pixel per CSS pixel keeps the pictures small.
    deviceScaleFactor: 1,
  },
});
