import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end smoke tests (`yarn test:e2e`, #3444): a real Chromium against a
 * running app with the demo data, such as `bash scripts/quickstart.sh
 * --detach`. They start no server of their own. E2E_BASE_URL points them at
 * another address. Vitest skips `e2e/` (vitest.config.ts).
 */
export default defineConfig({
  testDir: './e2e',
  // The quickstart runs Next.js in development mode: each page compiles the
  // first time it is opened, which can take a minute on a CI machine.
  timeout: 180_000,
  expect: { timeout: 60_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:3000',
    navigationTimeout: 120_000,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
