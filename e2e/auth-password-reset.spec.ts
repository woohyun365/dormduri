import { expect, test, type Page } from '@playwright/test';
import { arrivalCopy } from '@web/screens/account/model/arrivalCopy';
import { emailCodeCopy } from '@web/screens/ui/model/emailCodeCopy';
import { questionName } from '@web/screens/auth/model/question';
import { loginCopy } from '@web/screens/auth/model/loginCopy';
import {
  newPasswordCopy,
  passwordResetCompleteCopy,
} from '@web/screens/auth/model/passwordResetCopy';
import { createAuthE2eAccount, loginOnScreen, type AuthE2eAccount } from './support/auth-accounts';
import { markStubMail, stubMailCode, waitForCodeCheckRoom } from './support/stub-mail';

/**
 * Password reset journeys of the Auth scenario catalog (VP-01, VP-11): the code comes from the stub sender's line
 * (support/stub-mail.ts) and the member is one this journey made (support/auth-accounts.ts).
 */
const NEW_PASSWORD = 'Reset-journey-2026';

async function resetPassword(page: Page, account: AuthE2eAccount) {
  await page.goto('/password-reset');
  await page
    .getByRole('textbox', { name: emailCodeCopy.emailLabel, exact: true })
    .fill(account.email);
  const mark = markStubMail();
  await page.getByRole('button', { name: emailCodeCopy.request }).click();
  const code = await stubMailCode('reset', mark);
  await waitForCodeCheckRoom('reset');
  // The last digit sends the code.
  await page.getByRole('textbox', { name: emailCodeCopy.codeLabel, exact: true }).fill(code);

  await expect(
    page.getByRole('heading', { level: 1, name: questionName(newPasswordCopy.title) }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: newPasswordCopy.label, exact: true }).fill(NEW_PASSWORD);
  await page
    .getByRole('textbox', { name: newPasswordCopy.confirmLabel, exact: true })
    .fill(NEW_PASSWORD);
  await page.getByRole('button', { name: newPasswordCopy.submit, exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: passwordResetCompleteCopy.title }),
  ).toBeVisible();
}

// Every journey starts signed out: the project default storage state is the seeded viewer, and browser.newContext()
// takes it too.
test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Auth password reset journeys', () => {
  test.describe.configure({ retries: 0 });

  test('VP-01 a reset from the school email lets the new password in and keeps the old one out', async ({
    page,
  }) => {
    const account = createAuthE2eAccount('vp01');
    await resetPassword(page, account);

    await page.getByRole('link', { name: passwordResetCompleteCopy.login }).click();
    await expect(page).toHaveURL(/\/login\?reset=success$/u);
    await expect(
      page.getByRole('status').filter({ hasText: loginCopy.passwordResetComplete.title }),
    ).toBeVisible();

    await page
      .getByRole('textbox', { name: loginCopy.emailLabel, exact: true })
      .fill(account.email);
    await page
      .getByRole('textbox', { name: loginCopy.passwordLabel, exact: true })
      .fill(account.password);
    await page.getByRole('button', { name: loginCopy.submit, exact: true }).click();
    await expect(page.getByRole('alert').getByText(loginCopy.invalidCredentials)).toBeVisible();

    await loginOnScreen(page, { email: account.email, password: NEW_PASSWORD }, { open: false });
    await expect(page.getByRole('heading', { level: 1, name: arrivalCopy.title })).toBeVisible();
  });

  test('VP-11 a reset ends the sessions of every device and signs no device in', async ({
    browser,
  }) => {
    const account = createAuthE2eAccount('vp11');
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    await loginOnScreen(otherPage, account);
    await expect(
      otherPage.getByRole('heading', { level: 1, name: arrivalCopy.title }),
    ).toBeVisible();

    const resetting = await browser.newContext();
    const page = await resetting.newPage();
    await resetPassword(page, account);

    // The device that reset is not signed in, and the other device's next request goes to the login screen.
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login\?next=%2Faccount$/u);
    await otherPage.goto('/account');
    await expect(otherPage).toHaveURL(/\/login\?next=%2Faccount$/u);
    await other.close();
    await resetting.close();
  });
});
