import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run the page in Chromium at phone size, built with
// `--mode e2e` so a stand-in plays the Android plugin (src/platform/standin.ts).
// Its tracking service records from a simulated GPS (tests/e2e/helpers.ts),
// so the whole UI runs without a phone or a network: map tiles are refused.
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: 'http://localhost:4173',
    trace: 'off',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
