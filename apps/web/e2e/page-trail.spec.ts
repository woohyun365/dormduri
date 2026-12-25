import { expect, test, type Page } from '@playwright/test';
import { mePaths, settingsPaths } from '@/screens/settings/model/settingsPaths';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// The way up over a page's title and the browser's own history (#1528): going up returns to the entry already there
// instead of adding one, so the browser's back button never walks the pages the member has left.
const current = makeCurrentUser();

/** The way up over the title, not the links of the bar with the same name. */
const up = (page: Page, name: string) =>
  page.locator('a:not(header a)').filter({ hasText: new RegExp(`^${name}$`, 'u') });

const entries = (page: Page) => page.evaluate(() => window.history.length);

test.describe('윗 화면으로 가는 경로', () => {
  test.beforeEach(async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
    await page.route('**/api/auth/session/resolve', (route) =>
      route.fulfill({ json: { status: 'authenticated', user: current.user } }),
    );
    await page.route('**/api/users/me', (route) => route.fulfill({ json: current }));
  });

  test('경로로 두 번 올라간 뒤 브라우저의 뒤로 가기는 떠난 화면이 아니라 바로 앞 화면을 연다', async ({
    page,
  }) => {
    await page.goto(mePaths.hub);
    await page.locator(`a[href="${mePaths.profile}"]`).click();
    await page.locator(`a[href="${mePaths.college}"]`).click();
    await expect(page).toHaveURL(mePaths.college);
    const deepest = await entries(page);

    await up(page, '내 프로필').click();
    await expect(page).toHaveURL(mePaths.profile);
    await up(page, '내 정보').click();
    await expect(page).toHaveURL(mePaths.hub);
    expect(await entries(page)).toBe(deepest);

    await page.goto(servicePaths.inquiries);
    await page.goBack();
    await expect(page).toHaveURL(mePaths.hub);
    await page.goForward();
    await expect(page).toHaveURL(servicePaths.inquiries);
  });

  test('경로를 빠르게 두 번 눌러도 한 번만 되돌아간다', async ({ page }) => {
    await page.goto(mePaths.hub);
    await page.locator(`a[href="${mePaths.profile}"]`).click();
    await page.locator(`a[href="${mePaths.college}"]`).click();
    await expect(page).toHaveURL(mePaths.college);

    await up(page, '내 프로필').evaluate((link: HTMLElement) => {
      link.click();
      link.click();
    });
    await expect(page).toHaveURL(mePaths.profile);
    // Going forward finds the page just left: only one step was taken, and none is still to come.
    await page.goForward();
    await expect(page).toHaveURL(mePaths.college);
  });

  test('주소로 바로 연 화면에서 올라가면 그 자리가 윗 화면으로 바뀐다', async ({ page }) => {
    await page.goto(servicePaths.settings);
    await page.goto(mePaths.college);
    const before = await entries(page);

    await up(page, '내 프로필').click();
    await expect(page).toHaveURL(mePaths.profile);
    expect(await entries(page)).toBe(before);
    await page.goBack();
    await expect(page).toHaveURL(servicePaths.settings);
  });

  test('경로의 앞 이름은 여러 단계를 한 번에 되돌린다', async ({ page }) => {
    await page.goto(settingsPaths.hub);
    await page.locator(`a[href="${settingsPaths.about}"]`).click();
    await page.locator(`a[href="${settingsPaths.licenses}"]`).click();
    await expect(page).toHaveURL(settingsPaths.licenses);

    await up(page, '설정').click();
    await expect(page).toHaveURL(settingsPaths.hub);
    await page.goForward();
    await expect(page).toHaveURL(settingsPaths.about);
  });

  test('새 탭으로 열면 보던 화면은 그대로다', async ({ page, context, isMobile }) => {
    test.skip(isMobile, '조합 키가 없는 기기');
    await page.goto(mePaths.profile);
    const opened = context.waitForEvent('page');
    await up(page, '내 정보').click({ modifiers: ['ControlOrMeta'] });
    await expect(await opened).toHaveURL(mePaths.hub);
    await expect(page).toHaveURL(mePaths.profile);
  });
});
