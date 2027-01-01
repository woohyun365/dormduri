import { expect, test, type Page } from '@playwright/test';
import { inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// A long talk opens at its last message (Owner 2026-12-30), and scrolls in its frame (Owner 2027-01-01). Next.js puts the page
// it moves to at its top, so where the talk ends up is seen here only: on the first read, and with the last value of a page read before, which is there at once.
const at = (minute: number) => `2026-12-20T00:${String(minute).padStart(2, '0')}:00.000Z`;
const ticket = {
  id: 't1',
  category: 'ACCOUNT',
  subject: '문의 t1',
  status: 'WAITING_OPERATOR',
  relatedEntityId: null,
  appealCategory: null,
  emailReplyConsent: false,
  lastMessageAt: at(30),
  closedAt: null,
  createdAt: at(0),
  updatedAt: at(30),
};
const messages = Array.from({ length: 30 }, (_, index) => ({
  id: `m${index + 1}`,
  ticketId: 't1',
  senderType: index % 2 === 0 ? 'USER' : 'OPERATOR',
  createdAt: at(index),
  body: `${index + 1}번째 글`,
}));

const last = (page: Page) => page.getByText('30번째 글', { exact: true });
/** What scrolls: the talk, between its title and the box to write in. */
const talk = (page: Page) => page.getByRole('region', { name: inquiryDetailCopy.talk });
const talkTop = (page: Page) => talk(page).evaluate((element) => element.scrollTop);
const openFromList = (page: Page) =>
  page
    .locator(`a[href="${inquiryPath('t1')}"]`)
    .filter({ visible: true })
    .first()
    .click();

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await context.route('**/api/auth/session/resolve', (route) =>
    route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
  );
  await context.route('**/api/support/tickets*', (route) =>
    route.fulfill({
      json: {
        items:
          new URL(route.request().url()).searchParams.get('group') === 'CLOSED' ? [] : [ticket],
        pageInfo: { hasNextPage: false, nextCursor: null },
      },
    }),
  );
  await context.route('**/api/support/tickets/t1', (route) =>
    route.fulfill({ json: { ticket, messages } }),
  );
});

test('긴 문의는 주소로 열어도, 목록에서 열어도, 다시 열어도 마지막 글에서 열린다', async ({
  page,
}) => {
  await page.goto(inquiryPath('t1'));
  await expect(last(page)).toBeInViewport({ ratio: 1 });

  await page.goto(servicePaths.inquiries);
  for (const time of ['처음', '다시']) {
    await openFromList(page);
    await expect(page).toHaveURL(inquiryPath('t1'));
    await expect(last(page), time).toBeInViewport({ ratio: 1 });
    // It stays there once the page has settled.
    await page.waitForTimeout(500);
    await expect(last(page), time).toBeInViewport({ ratio: 1 });
    await page.goBack();
    await expect(page).toHaveURL(servicePaths.inquiries);
  }
});

// The words come in at the end of the talk at once: no frame has them with the talk still at its top.
test('느리게 읽은 긴 문의도 위에서 아래로 뛰는 장면 없이 마지막 글로 바뀐다', async ({ page }) => {
  await page.route('**/api/support/tickets/t1', async (route) => {
    await page.waitForTimeout(700);
    await route.fulfill({ json: { ticket, messages } });
  });
  await page.addInitScript((name) => {
    const places = new Set<number>();
    (window as unknown as { places: Set<number> }).places = places;
    const look = () => {
      const talk = document.querySelector(`[role=region][aria-label="${name}"]`);
      if (talk?.querySelector('ol > li')) places.add(Math.round(talk.scrollTop));
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, inquiryDetailCopy.talk);
  await page.goto(inquiryPath('t1'));
  await expect(talk(page).locator('[data-skeleton]').first()).toBeVisible();
  await expect(last(page)).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(500);
  const places = await page.evaluate(() => [
    ...(window as unknown as { places: Set<number> }).places,
  ]);
  expect(places).toHaveLength(1);
  expect(places[0]).toBeGreaterThan(0);
});

test('연 뒤에 회원이 옮긴 자리는 문의를 다시 읽어도 그대로다', async ({ page }) => {
  await page.goto(inquiryPath('t1'));
  await expect(last(page)).toBeInViewport({ ratio: 1 });
  await talk(page).evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
  const again = page.waitForResponse('**/api/support/tickets/t1');
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await again;
  await page.waitForTimeout(300);
  expect(await talkTop(page)).toBe(0);
});

// The address keeps ?sent=1 after an inquiry is sent (/support/inquiries/new): what the page shows on top decides, not it.
const sent = `${inquiryPath('t1')}?sent=1`;
const afterSending = (page: Page) =>
  page.getByText(inquiryDetailCopy.next.inquiry, { exact: true });

test('보낸 뒤의 주소로 다시 열어도, 보낸 뒤의 안내가 없으면 마지막 글에서 열린다', async ({
  page,
}) => {
  await page.goto(sent);
  await expect(last(page)).toBeInViewport({ ratio: 1 });
  await expect(afterSending(page)).toHaveCount(0);
});

test('보낸 뒤의 안내가 있으면 맨 위에서 열리고, 열어 둔 사이 답변이 와서 안내가 없어져도 움직이지 않는다', async ({
  page,
}) => {
  let answered = false;
  await page.route('**/api/support/tickets/t1', (route) =>
    route.fulfill({
      json: answered
        ? {
            ticket: { ...ticket, status: 'WAITING_USER' },
            messages: [
              ...messages,
              { ...messages[1], id: 'm31', createdAt: at(31), body: '새 답변' },
            ],
          }
        : { ticket: { ...ticket, status: 'OPEN' }, messages },
    }),
  );
  await page.goto(sent);
  await expect(afterSending(page)).toBeInViewport();
  expect(await talkTop(page)).toBe(0);
  answered = true;
  await page.evaluate(() => {
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.getByText('새 답변', { exact: true })).toBeAttached();
  await expect(afterSending(page)).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(await talkTop(page)).toBe(0);
});
