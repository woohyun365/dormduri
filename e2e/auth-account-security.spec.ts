import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { resolveAuthCookieNames } from '@web/config/auth-cookie.config';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { devicesCopy } from '@web/screens/account/model/devicesCopy';
import { passwordChangeCopy } from '@web/screens/account/model/passwordChangeCopy';
import { createAuthE2eAccount, loginOnScreen, type AuthE2eAccount } from './support/auth-accounts';
import { expectStubMail, markStubMail } from './support/stub-mail';

/**
 * Account security journeys of the Auth scenario catalog (VP-16, VL-19, VL-33): one member on two or three browser
 * contexts, each a device with a session of its own.
 */
const runtimeMode =
  process.env.HOME_E2E_WEB_RUNTIME_MODE === 'production' ? 'production' : 'development';
const cookieNames = resolveAuthCookieNames(runtimeMode);
const NEW_PASSWORD = 'Changed-journey-2026';

async function device(
  browser: Browser,
  account: AuthE2eAccount,
  options: { keepSignedIn?: boolean } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await loginOnScreen(page, account, options);
  await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
  return { context, page };
}

/** The device's next request reaches the login screen. */
async function expectSignedOut(page: Page) {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/login\?next=%2Faccount$/u);
}

async function expectSignedIn(page: Page) {
  await page.goto('/account');
  await expect(page).toHaveURL(/\/account$/u);
  await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
}

// Every journey starts signed out: the project default storage state is the seeded viewer, and browser.newContext()
// takes it too.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Auth account security journeys', () => {
  test.describe.configure({ retries: 0 });

  test('VP-16 a password change keeps this device signed in, ends the other and sends the notice', async ({
    browser,
  }) => {
    const account = createAuthE2eAccount('vp16');
    const here = await device(browser, account, { keepSignedIn: true });
    const other = await device(browser, account);

    await here.page.goto('/account/password');
    await here.page
      .getByLabel(passwordChangeCopy.currentLabel, { exact: true })
      .fill(account.password);
    await here.page.getByLabel(passwordChangeCopy.label, { exact: true }).fill(NEW_PASSWORD);
    await here.page.getByLabel(passwordChangeCopy.confirmLabel, { exact: true }).fill(NEW_PASSWORD);
    const mark = markStubMail();
    await here.page.getByRole('button', { name: passwordChangeCopy.submit, exact: true }).click();
    await expect(
      here.page.getByRole('status').filter({ hasText: passwordChangeCopy.changed.title }),
    ).toBeVisible();
    await expectStubMail('password-changed', mark);

    // This device keeps its session and its keep-signed-in choice; the other device is signed out.
    await expectSignedIn(here.page);
    const renewal = (await here.context.cookies()).find(
      (cookie) => cookie.name === cookieNames.renewal,
    );
    expect(renewal?.expires ?? -1).toBeGreaterThan(Date.now() / 1000);
    await expectSignedOut(other.page);

    await here.context.close();
    await other.context.close();
  });

  test('VL-19 ending another device on the device list signs that device out and keeps this one', async ({
    browser,
  }) => {
    const account = createAuthE2eAccount('vl19');
    const here = await device(browser, account);
    const other = await device(browser, account);

    await here.page.goto('/account/devices');
    const list = here.page.getByRole('list', { name: devicesCopy.listName });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    const otherItem = list.getByRole('listitem').filter({ hasNotText: devicesCopy.current });
    await otherItem
      .getByRole('button', { name: new RegExp(`^${devicesCopy.logout}`, 'u') })
      .click();
    const confirm = here.page.getByRole('alertdialog', { name: devicesCopy.confirmTitle });
    await confirm.getByRole('button', { name: devicesCopy.logout, exact: true }).click();
    await expect(
      here.page.getByRole('status').filter({ hasText: /에서 로그아웃했어요$/u }),
    ).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(1);

    await expectSignedOut(other.page);
    await expectSignedIn(here.page);
    await here.context.close();
    await other.context.close();
  });

  test('VL-33 logging out every other device ends both and keeps this one', async ({ browser }) => {
    const account = createAuthE2eAccount('vl33');
    const here = await device(browser, account);
    const second = await device(browser, account);
    const third = await device(browser, account);

    await here.page.goto('/account/devices');
    await here.page.getByRole('button', { name: devicesCopy.logoutOthers, exact: true }).click();
    const confirm = here.page.getByRole('alertdialog', { name: devicesCopy.othersConfirmTitle });
    await expect(confirm.getByText(devicesCopy.othersConfirmBody(2))).toBeVisible();
    await confirm.getByRole('button', { name: devicesCopy.othersConfirm, exact: true }).click();
    await expect(
      here.page.getByRole('status').filter({ hasText: devicesCopy.loggedOutOthers(2) }),
    ).toBeVisible();
    // With no other device left the button is gone.
    await expect(
      here.page.getByRole('button', { name: devicesCopy.logoutOthers, exact: true }),
    ).toHaveCount(0);

    await expectSignedOut(second.page);
    await expectSignedOut(third.page);
    await expectSignedIn(here.page);
    for (const each of [here, second, third]) await each.context.close();
  });
});
