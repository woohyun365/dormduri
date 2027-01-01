import { expect, test, type Locator, type Page } from '@playwright/test';
import { blocksCopy } from '@/screens/safety/model/safetyCopy';
import { inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import { faqQuestionPath, inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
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

const at = '2026-12-20T00:00:00.000Z';
const ticket = {
  category: 'ACCOUNT',
  status: 'WAITING_USER',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: false,
  lastMessageAt: at,
  closedAt: null,
  createdAt: at,
  updatedAt: at,
};
const tickets = {
  items: Array.from({ length: 30 }, (_, index) => ({
    ...ticket,
    id: `t${index}`,
    subject: `문의 ${index}`,
  })),
  pageInfo: { hasNextPage: false, nextCursor: null },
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
  await context.route('**/api/support/tickets*', (route) => {
    const closed = new URL(route.request().url()).searchParams.get('group') === 'CLOSED';
    return route.fulfill({ json: closed ? { ...tickets, items: [] } : tickets });
  });
});

test('내린 화면에서 막대로 옮기면 새 화면은 첫 장면부터 맨 위이고, 뒤로 가면 보던 자리다', async ({
  page,
}) => {
  // Below lg, where the inquiries scroll as a page: beside what they open they scroll in their own part.
  await page.setViewportSize({ width: 820, height: 800 });
  await watchFrames(page);
  // The page it moves to is long from its first frame, as this tab has read it: a shorter one has no place but its top.
  await page.goto(servicePaths.support);
  await expect(page.locator('main details').first()).toBeVisible();
  await page.locator(`nav a[href="${servicePaths.inquiries}"]`).click();
  await expect(page).toHaveURL(servicePaths.inquiries);
  await expect(page.locator(`main a[href="${inquiryPath('t29')}"]`)).toBeVisible();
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
  await expect(page).toHaveURL(servicePaths.inquiries);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(700);
});

const barEnd = (page: Page) =>
  page
    .locator('header')
    .first()
    .evaluate((element) => element.getBoundingClientRect().bottom);

// Its own gap and no more: the bar's room is not counted twice.
async function expectRightUnder(edge: () => Promise<number>, place: Locator) {
  const gap = async () =>
    (await place.evaluate((element) => element.getBoundingClientRect().top)) - (await edge());
  await expect.poll(gap).toBeLessThanOrEqual(28);
  expect(await gap()).toBeGreaterThanOrEqual(8);
}

test('질문의 주소를 열면 그 질문이 막대 바로 아래에 선다', async ({ page }) => {
  await page.goto(faqQuestionPath('q15'));
  const opened = page.locator('details[open]');
  await expect(opened).toHaveCount(1);
  await expectRightUnder(() => barEnd(page), opened);
});

// A talk opens at its last message, and one longer than what shows of it at that message's start (fe.state.talk-opens-last):
// under the title, which stays over the talk.
for (const [name, query] of [
  ['문의의 주소로', ''],
  ['보낸 뒤의 주소로', '?sent=1'],
] as const) {
  test(`${name} 열면 대화 칸보다 긴 마지막 글의 첫 줄이 제목 줄 바로 아래에 선다`, async ({
    page,
  }) => {
    const messages = Array.from({ length: 4 }, (_, index) => ({
      id: `m${index}`,
      ticketId: 't1',
      senderType: index % 2 === 0 ? 'USER' : 'OPERATOR',
      createdAt: at,
      body: Array.from({ length: 60 }, (_line, line) => `${index}번 글 ${line}째 줄`).join('\n'),
    }));
    await page.route('**/api/support/tickets/t1', (route) =>
      route.fulfill({ json: { ticket: { ...ticket, id: 't1', subject: '문의 1' }, messages } }),
    );
    await page.goto(`${inquiryPath('t1')}${query}`);
    const last = page.getByRole('listitem').filter({ hasText: '3번 글 0째 줄' });
    await expect(last).toBeVisible();
    const talk = page.getByRole('region', { name: inquiryDetailCopy.talk });
    await expect.poll(() => talk.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expectRightUnder(
      () => talk.evaluate((element) => element.getBoundingClientRect().top),
      last,
    );
  });
}

// The bar and the notice of what is done have the same z-index, so the later one in the document is on top.
test('내린 화면에서 끝났다는 안내가 붙어 있는 막대 위에 보이고 눌러 치울 수 있다', async ({
  page,
}) => {
  await page.route('**/api/blocks*', (route) =>
    route.fulfill({
      json: {
        items: Array.from({ length: 20 }, (_, index) => ({
          id: `b${index}`,
          blockedUserId: `u${index}`,
          blockedAt: at,
          note: null,
          visibility: 'VISIBLE',
          displayName: `룸메${index}`,
        })),
        pageInfo: { hasNextPage: false, nextCursor: null },
        emptyState: null,
        serverTime: at,
      },
    }),
  );
  await page.route('**/api/blocks/u19', (route) =>
    route.fulfill({ json: { deleted: true, listMetadata: { serverTime: at } } }),
  );
  await page.goto(servicePaths.blocks);
  await page.getByRole('button', { name: /룸메19$/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: blocksCopy.unblock }).click();
  const words = blocksCopy.unblocked('룸메19');
  await expect(page.getByRole('status').filter({ hasText: words })).toHaveCount(1);
  await scrollTo(page, 300);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);

  const notice = page.getByText(words).filter({ visible: true }).last();
  const pill = (await notice.boundingBox())!;
  const bar = (await page.locator('header').first().boundingBox())!;
  // They stand over each other here, or the check sees nothing.
  expect(bar.y).toBe(0);
  expect(pill.y).toBeLessThan(bar.height);
  // By itself it goes only after five seconds.
  await page.mouse.click(pill.x + pill.width / 2, Math.min(pill.y + pill.height, bar.height) - 2);
  await expect(notice).toBeHidden({ timeout: 1_500 });
});
