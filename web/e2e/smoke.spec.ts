import { expect, test, type Page } from '@playwright/test';

/**
 * Smoke test (#3444): the demo account signs in and the main pages render.
 * Needs the demo data from supabase/seed.sql (scripts/quickstart.sh loads it).
 */
const DEMO_EMAIL = 'demo@ansvisor.local';
const DEMO_PASSWORD = 'demo123';
const DEMO_BRAND = 'Acme Coffee';

/** Opens a page and checks it answered and shows no Next.js error screen. */
async function openPage(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), `${path} answered with an error`).toBeLessThan(400);
  await expect(page.getByText(/application error|internal server error/i)).toHaveCount(0);
}

/**
 * Fills the log-in form and waits until the page has taken both values. What
 * is typed before React runs on the page is dropped, so it types again until
 * the button is no longer dim, which only the form's own state changes.
 */
async function fillSignIn(page: Page) {
  const email = page.getByLabel('Email', { exact: true });
  const password = page.getByLabel('Password', { exact: true });
  const logIn = page.getByRole('button', { name: 'Log in', exact: true });
  await expect(async () => {
    // Emptied first: typing the same text again would not count as a change.
    await email.clear();
    await email.fill(DEMO_EMAIL);
    await password.clear();
    await password.fill(DEMO_PASSWORD);
    await expect(logIn).toHaveCSS('opacity', '1', { timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
}

test('the demo account signs in and the dashboard pages render', async ({ page }) => {
  // An exception thrown in the browser (a crashed component) fails the test.
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await openPage(page, '/sign-in');
  await fillSignIn(page);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();

  // The dashboard, with the demo brand.
  await page.waitForURL(/\/dashboard/);
  await expect(page.getByText(DEMO_BRAND).first()).toBeVisible();

  // One more page: Prompts.
  await openPage(page, '/dashboard/prompts');
  await expect(page.getByRole('heading', { level: 1, name: 'Prompts' })).toBeVisible();

  expect(pageErrors, 'errors thrown in the browser').toEqual([]);
});
