import { expect, test, type Locator, type Page } from '@playwright/test';
import { inquiriesCopy, inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// A list and what it opens are two addresses of one page (fe.ds.list-beside-detail, Owner 2027-01-01): what stays and where
// the page stands between them is seen here only. How they look is checked on the stories
// (e2e/storybook/list-detail.storybook.ts).
const at = '2026-12-20T00:00:00.000Z';
const ticket = {
  category: 'ACCOUNT',
  status: 'WAITING_OPERATOR',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: false,
  lastMessageAt: at,
  closedAt: null,
  createdAt: at,
  updatedAt: at,
};
const items = Array.from({ length: 20 }, (_, index) => ({
  ...ticket,
  id: `t${index}`,
  subject: `문의 ${index}`,
}));
const faq = {
  items: Array.from({ length: 30 }, (_, index) => ({
    id: `q${index}`,
    category: 'ACCOUNT',
    question: `질문 ${index}`,
    answer: '첫 줄\n둘째 줄',
  })),
};

let listReads: number;
test.beforeEach(async ({ context, baseURL }) => {
  listReads = 0;
  await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await context.route('**/api/auth/session/resolve', (route) =>
    route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
  );
  await context.route('**/api/support/faq*', (route) => route.fulfill({ json: faq }));
  await context.route('**/api/support/tickets*', (route) => {
    const closed = new URL(route.request().url()).searchParams.get('group') === 'CLOSED';
    // The page reads both halves of the list at a time.
    if (!closed) listReads += 1;
    return route.fulfill({
      json: {
        items: closed ? [] : items,
        pageInfo: { hasNextPage: false, nextCursor: null },
      },
    });
  });
  await context.route('**/api/support/tickets/t*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1)!;
    return route.fulfill({
      json: {
        ticket: items.find((item) => item.id === id),
        messages: [
          { id: `m-${id}`, ticketId: id, senderType: 'USER', createdAt: at, body: `${id}의 글` },
        ],
      },
    });
  });
});

const list = (page: Page) => page.getByRole('region', { name: inquiriesCopy.title });
const row = (page: Page, index: number) =>
  page.locator(`main a[href="${inquiryPath(`t${index}`)}"]`);
const pageTop = (page: Page) => page.evaluate(() => window.scrollY);

/**
 * Where the page, or a part that scrolls, comes to rest: its place once it has been the same for thirty frames in a row. An
 * effect that comes after the words (the router's own scroll) moves it within those, and a slow machine draws them slower.
 */
const restsAt = (page: Page, part?: Locator) =>
  (part ?? page.locator('html')).evaluate(
    (element, whole) =>
      new Promise<number>((resolve) => {
        const place = () => (whole ? window.scrollY : element.scrollTop);
        let last = place();
        let same = 0;
        const look = () => {
          const now = place();
          same = now === last ? same + 1 : 0;
          last = now;
          if (same < 30) requestAnimationFrame(look);
          else resolve(now);
        };
        requestAnimationFrame(look);
      }),
    part === undefined,
  );

test('두 칸에서는 줄을 옮겨도 목록을 다시 읽지 않고 내린 자리도 그대로다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await page.goto(servicePaths.inquiries);
  await expect(page.getByText(inquiriesCopy.unchosen)).toBeVisible();
  await expect(row(page, 19)).toBeVisible();
  const top = () => restsAt(page, list(page));
  await list(page).evaluate((element) => element.scrollTo({ top: 400, behavior: 'instant' }));
  const place = await top();
  expect(place).toBeGreaterThan(100);
  const reads = listReads;
  // A mark the list loses if it is drawn anew.
  await list(page).evaluate((element) => element.setAttribute('data-e2e', 'same'));

  for (const index of [8, 9]) {
    await row(page, index).click();
    await expect(page).toHaveURL(inquiryPath(`t${index}`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(`문의 ${index}`);
    await expect(page.getByText(`t${index}의 글`, { exact: true })).toBeVisible();
    await expect(row(page, index)).toHaveAttribute('aria-current', 'page');
    await expect(list(page).locator('[aria-current]')).toHaveCount(1);
    expect(await top()).toBe(place);
  }
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('문의 8');
  expect(await top()).toBe(place);
  await expect(list(page)).toHaveAttribute('data-e2e', 'same');
  expect(listReads).toBe(reads);
});

test('휴대전화에서는 한 화면씩이고, 뒤로 가면 목록에서 보던 자리다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto(servicePaths.inquiries);
  await expect(row(page, 19)).toBeVisible();
  await expect(page.getByText(inquiriesCopy.unchosen)).toBeHidden();
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: 'instant' }));
  await row(page, 10).click();
  await expect(page.getByRole('region', { name: inquiryDetailCopy.talk })).toBeVisible();
  await expect(page.getByText('t10의 글', { exact: true })).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  expect(await restsAt(page)).toBe(0);
  await page.goBack();
  await expect(page).toHaveURL(servicePaths.inquiries);
  await expect.poll(() => pageTop(page)).toBe(500);
});

// What the address changed stands beside the list, and a page that shows the list alone does not draw it.
test('목록만 보이는 화면으로 옮겨도 맨 위에서 시작한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  // The list as this tab has read it: a page that is long from its first frame keeps the place it is given.
  await page.goto(servicePaths.inquiries);
  await expect(row(page, 19)).toBeVisible();
  await page.locator(`nav a[href="${servicePaths.support}"]`).last().click();
  await expect(page.locator('main details').first()).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
  await page
    .locator(`nav a[href="${servicePaths.inquiries}"]`)
    .last()
    .evaluate((link: HTMLElement) => link.click());
  await expect(page).toHaveURL(servicePaths.inquiries);
  await expect(row(page, 19)).toBeVisible();
  expect(await restsAt(page)).toBe(0);

  // From an inquiry opened by its address, on a window too low for its frame and moved down, by the way up over its title.
  // (Opened from the list, that way goes back to where the list was.)
  await page.setViewportSize({ width: 390, height: 260 });
  await page.goto(inquiryPath('t3'));
  await expect(page.getByText('t3의 글', { exact: true })).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 100_000, behavior: 'instant' }));
  expect(await pageTop(page)).toBeGreaterThan(40);
  await page
    .locator(`main a[href="${servicePaths.inquiries}"]`)
    .first()
    .evaluate((link: HTMLElement) => link.click());
  await expect(page).toHaveURL(servicePaths.inquiries);
  await expect(row(page, 19)).toBeVisible();
  expect(await restsAt(page)).toBe(0);
});
