import { expect, test, type Page } from '@playwright/test';
import { faqQuestionPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// The bar that stays at the top while the page scrolls (fe.ds.member-bar), between pages and at the places a page is
// opened at. What it does on one page is checked on the stories (e2e/storybook/service-bar.storybook.ts).
declare global {
  interface Window {
    /** Every frame's address, place of the page and top of the bar, since the last look. */
    barFrames?: { path: string; y: number; bar: number | null }[];
  }
}

const faq = {
  items: Array.from({ length: 30 }, (_, index) => ({
    id: `q${index}`,
    category: 'ACCOUNT',
    question: `질문 ${index}`,
    answer: '첫 줄\n둘째 줄',
  })),
};

async function watchFrames(page: Page) {
  await page.addInitScript(() => {
    const look = () => {
      (window.barFrames ??= []).push({
        path: location.pathname,
        y: window.scrollY,
        bar: document.querySelector('header')?.getBoundingClientRect().top ?? null,
      });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

const scrollTo = (page: Page, top: number) =>
  page.evaluate((to) => {
    window.scrollTo({ top: to, behavior: 'instant' });
    delete window.barFrames;
  }, top);

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await context.route('**/api/auth/session/resolve', (route) =>
    route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
  );
  await context.route('**/api/support/faq*', (route) => route.fulfill({ json: faq }));
});

test('내린 화면에서 막대로 옮기면 새 화면은 첫 장면부터 맨 위이고, 뒤로 가면 보던 자리다', async ({
  page,
}) => {
  await watchFrames(page);
  // The page it moves to is long from its first frame, as this tab has read it: a shorter one has no place but its top.
  await page.goto(servicePaths.support);
  await expect(page.locator('main details').first()).toBeVisible();
  await page.locator(`main a[href="${servicePaths.faq}"]`).click();
  await expect(page).toHaveURL(servicePaths.faq);
  await expect(page.locator('main details')).toHaveCount(30);
  await scrollTo(page, 700);

  await page.locator(`header a[href="${servicePaths.support}"]`).click();
  await expect(page).toHaveURL(servicePaths.support);
  await page.waitForTimeout(1_000);
  const frames = (await page.evaluate(() => window.barFrames ?? [])).filter(
    ({ path }) => path === servicePaths.support,
  );
  expect(frames.length).toBeGreaterThan(5);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
  ).toBeGreaterThan(200);
  expect(frames.filter(({ y }) => y !== 0)).toEqual([]);
  // The bar is there in every frame of the way, at the same place.
  const all = await page.evaluate(() => window.barFrames ?? []);
  expect(all.filter(({ bar }) => bar !== 0)).toEqual([]);

  await page.goBack();
  await expect(page).toHaveURL(servicePaths.faq);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
});

test('질문의 주소를 열면 그 질문이 막대 바로 아래에 선다', async ({ page }) => {
  await page.goto(faqQuestionPath('q15'));
  const opened = page.locator('details[open]');
  await expect(opened).toHaveCount(1);
  const bar = () =>
    page
      .locator('header')
      .first()
      .evaluate((element) => element.getBoundingClientRect().bottom);
  const gap = async () =>
    (await opened.evaluate((element) => element.getBoundingClientRect().top)) - (await bar());
  // Its own gap and no more: the bar's room is not counted twice.
  await expect.poll(gap).toBeLessThanOrEqual(28);
  expect(await gap()).toBeGreaterThanOrEqual(8);
});
