import { expect, test } from '@playwright/test';
import { resolveAuthCookieNames } from '@web/config/auth-cookie.config';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { devicesCopy } from '@web/screens/account/model/devicesCopy';
import { createAuthE2eAccount, loginOnScreen } from './support/auth-accounts';

/**
 * Login journeys of the Auth scenario catalog (VL-10, VL-21) on the run's servers, each with a member of its own
 * (support/auth-accounts.ts). The catalog row is the source of each expectation.
 */
const runtimeMode =
  process.env.HOME_E2E_WEB_RUNTIME_MODE === 'production' ? 'production' : 'development';
const cookieNames = resolveAuthCookieNames(runtimeMode);
const DAY_SECONDS = 24 * 60 * 60;

// Every journey starts signed out: the project default storage state is the seeded viewer, and browser.newContext()
// takes it too.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Auth login journeys', () => {
  // A flaky journey is fixed, not retried (plan §11).
  test.describe.configure({ retries: 0 });

  test('VL-10 keep signed in: the renewal cookie lasts 7 days and a reopened browser is still signed in', async ({
    browser,
  }) => {
    const account = createAuthE2eAccount('vl10');
    const first = await browser.newContext();
    const page = await first.newPage();
    await loginOnScreen(page, account, { keepSignedIn: true });
    await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();

    const cookies = await first.cookies();
    const renewal = cookies.find((cookie) => cookie.name === cookieNames.renewal);
    expect(renewal, 'the renewal cookie').toBeDefined();
    const daysLeft = (renewal!.expires - Date.now() / 1000) / DAY_SECONDS;
    expect(daysLeft).toBeGreaterThan(6.9);
    expect(daysLeft).toBeLessThanOrEqual(7);

    // A browser that closes drops its session cookies; the persistent ones come back with it.
    const state = await first.storageState();
    await first.close();
    const reopened = await browser.newContext({
      storageState: { ...state, cookies: state.cookies.filter((cookie) => cookie.expires > 0) },
    });
    const again = await reopened.newPage();
    await again.goto('/account');
    await expect(again).toHaveURL(/\/account$/u);
    await expect(again.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
    await reopened.close();
  });

  test('VL-21 a protected screen opened signed out comes back after login', async ({ page }) => {
    const account = createAuthE2eAccount('vl21');
    await page.goto('/account/devices');
    await expect(page).toHaveURL(/\/login\?next=%2Faccount%2Fdevices$/u);

    await loginOnScreen(page, account, { open: false });
    await expect(page).toHaveURL(/\/account\/devices$/u);
    await expect(page.getByRole('heading', { level: 1, name: devicesCopy.title })).toBeVisible();
  });

  test('VL-21 a next address outside the service lands on the arrival screen', async ({ page }) => {
    const account = createAuthE2eAccount('vl21x');
    await page.goto(`/login?${new URLSearchParams({ next: 'https://example.com/account' })}`);

    await loginOnScreen(page, account, { open: false });
    await expect(page).toHaveURL(/\/account$/u);
    await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
  });
});
