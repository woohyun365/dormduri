import { loginCopy } from '@web/screens/auth/model/loginCopy';
import { landingCopy } from '@web/screens/landing/model/landingCopy';
import { accountMenuCopy } from '@web/screens/account/model/accountCopy';
import { settingsCopy } from '@web/screens/settings/model/settingsCopy';
import { supportCopy } from '@web/screens/support/model/supportCopy';
import { activityCopy } from '@web/screens/ui/model/activityCopy';
import { serviceInquiryAddress } from '@web/screens/ui/model/serviceNotices';
import { servicePaths } from '@web/screens/ui/model/servicePaths';
import type { Page } from '@playwright/test';
import { loginOnScreen } from '../support/auth-accounts';
import { createOpsMember } from '../support/ops-members';
import { expect, test } from '../support/ops-recording';
import { USER_WEB_URL } from '../support/ports';

async function expectHelpCenter(page: Page) {
  await expect(page).toHaveURL(new RegExp(`${servicePaths.support}$`, 'u'));
  await expect(page.getByRole('heading', { level: 1, name: supportCopy.title })).toBeVisible();
}

/** The way to the help center and the public address, before and after a login. */
test('the help center and the public address are reached before and after a login', async ({
  openRecordedContext,
}) => {
  const context = await openRecordedContext('visitor-then-member', { baseURL: USER_WEB_URL });
  const page = await context.newPage();

  await page.goto('/');
  const footer = page.getByRole('contentinfo');
  await expect(footer).toContainText(serviceInquiryAddress);
  await footer.getByRole('link', { name: landingCopy.footer.supportLabel, exact: true }).click();
  await expectHelpCenter(page);
  await expect(page.getByRole('list', { name: supportCopy.waysToWrite.name })).toContainText(
    serviceInquiryAddress,
  );

  await page.goto('/login');
  await page.getByRole('link', { name: loginCopy.helpCenter, exact: true }).click();
  await expectHelpCenter(page);

  await loginOnScreen(page, createOpsMember('help-center'));
  for (const path of [
    '/account',
    servicePaths.notifications,
    servicePaths.me,
    servicePaths.settings,
  ]) {
    await page.goto(path);
    await page
      .getByRole('banner')
      .getByRole('link', { name: activityCopy.support, exact: true })
      .click();
    await expectHelpCenter(page);
  }
  await page.getByRole('main').getByRole('link', { name: supportCopy.write }).first().click();
  await expect(page).toHaveURL(new RegExp(servicePaths.newInquiry, 'u'));

  // A member's help center offers the inquiry form instead of the address, which the policies in the settings show. From lg
  // the settings' menu leads to them.
  await page.goto(servicePaths.settings);
  await page
    .getByRole('navigation', { name: accountMenuCopy.name })
    .getByRole('link', { name: accountMenuCopy.about })
    .click();
  await page.getByRole('main').getByRole('link', { name: settingsCopy.rows.privacy }).click();
  await expect(page).toHaveURL(/\/privacy$/u);
  await expect(page.getByRole('contentinfo')).toContainText(serviceInquiryAddress);
});
