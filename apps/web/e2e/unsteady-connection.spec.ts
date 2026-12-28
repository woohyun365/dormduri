import { setTimeout } from 'node:timers/promises';
import { expect, test, type Page, type Route } from '@playwright/test';
import { connectionCopy } from '@/screens/ui/model/connectionCopy';
import { nicknameCopy } from '@/screens/settings/model/settingsCopy';
import { mePaths } from '@/screens/settings/model/settingsPaths';
import { activityCopy } from '@/screens/ui/model/activityCopy';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// A connection that is slow or gone for a while keeps the page and the login (#1605). What the browser itself does with a
// request that got no answer is seen here only; when to ask again is checked in src/auth.
const current = makeCurrentUser();
const session = { status: 'authenticated', user: current.user };
const { nickname } = current.displayIdentity;

const RESOLVE = '**/api/auth/session/resolve';

const signedIn = (route: Route) => route.fulfill({ json: session });

/** No session check is answered for this long from the first one, as when the connection is gone for a while. */
async function connectionGoneFor(page: Page, gone: number) {
  let from: number | undefined;
  await page.route(RESOLVE, async (route) => {
    from ??= Date.now();
    if (Date.now() - from < gone) await route.abort('connectionfailed');
    else await signedIn(route);
  });
}

/** Every session check is answered this late. */
async function checksTake(page: Page, wait: number) {
  await page.route(RESOLVE, async (route) => {
    await setTimeout(wait);
    await route.fulfill({ json: session }).catch(() => undefined);
  });
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await context.route('**/api/notifications/unread-count', (route) =>
    route.fulfill({ json: { unreadCount: 3 } }),
  );
  await context.route('**/api/users/me', (route) => route.fulfill({ json: current }));
  // The member's own page counts them.
  await context.route('**/api/blocks*', (route) =>
    route.fulfill({ json: { items: [], pageInfo: { hasNextPage: false, nextCursor: null } } }),
  );
});

const lostScreen = (page: Page) =>
  page.getByRole('heading', { name: '로그인 상태를 확인하지 못했어요' });
const notice = (page: Page) =>
  page.getByRole('status').filter({ hasText: connectionCopy.retrying });
const memberName = (page: Page) => page.getByText(nickname).filter({ visible: true }).first();

test('연결이 잠시 끊겨도 화면이 그대로 있고 스스로 이어진다', async ({ page }) => {
  await connectionGoneFor(page, 2_000);
  const asked = page.waitForRequest(RESOLVE);
  await page.goto(mePaths.hub);
  await asked;
  await setTimeout(1_000);
  await expect(lostScreen(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});

test('확인이 오래 걸려도 화면이 그대로 있다', async ({ page }) => {
  await checksTake(page, 4_500);
  const asked = page.waitForRequest(RESOLVE);
  await page.goto(mePaths.hub);
  await asked;
  await setTimeout(3_500);
  await expect(lostScreen(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});

test('낮은 창에서 알림 창을 열어도 안내가 창의 마지막 줄을 가리지 않는다', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, '알림 창은 넓은 화면에만 있다');
  const at = '2026-12-20T03:00:00.000Z';
  const items = Array.from({ length: 5 }, (_, index) => ({
    id: `n${index}`,
    kind: 'SUPPORT_TICKET_REPLIED',
    target: { type: 'SUPPORT_TICKET', id: `t${index}` },
    payload: { status: 'WAITING_USER', occurredAt: at },
    sender: { type: 'OPERATOR', displayName: '돔두리 운영팀' },
    subject: `문의 ${index}`,
    readAt: null,
    createdAt: at,
  }));
  await page.route('**/api/notifications?*', (route) =>
    route.fulfill({ json: { items, pageInfo: { hasNextPage: false, nextCursor: null } } }),
  );
  await page.setViewportSize({ width: 1280, height: 560 });
  await page.route(RESOLVE, signedIn);
  await page.route('**/api/users/me', (route) => route.abort('connectionfailed'));
  await page.goto(mePaths.hub);
  await expect(notice(page)).toBeVisible();

  await page.getByRole('button', { name: /^알림/ }).click();
  const window = page.getByRole('dialog', { name: activityCopy.notifications });
  const all = window.getByRole('link', { name: activityCopy.window.all });
  await expect(window.getByText('문의 4')).toBeVisible();
  // They stand over each other here, or the check sees nothing.
  const last = (await all.boundingBox())!;
  const pill = (await page.locator('.notice > div').boundingBox())!;
  expect(pill.y).toBeLessThan(last.y + last.height);
  // The notice lets presses through until it has its button. With all of it taking them, the press lands on what is drawn on top.
  await page.addStyleTag({ content: '.notice > div { pointer-events: auto }' });
  await page.mouse.click(pill.x + pill.width / 2, last.y + last.height / 2);
  await expect(page).toHaveURL(servicePaths.notifications);
});

test('휴대전화에서 화면 아래에 선 단추를 안내가 가리지 않는다', async ({ page, isMobile }) => {
  test.skip(!isMobile, '단추가 화면 아래에 서는 것은 휴대전화뿐이다');
  await page.route(RESOLVE, signedIn);
  await page.goto(mePaths.hub);
  await expect(memberName(page)).toBeVisible();
  // The page opens with the values read a moment ago, and its own read gets no answer.
  await page.route('**/api/users/me', (route) => route.abort('connectionfailed'));
  for (const path of [mePaths.profile, mePaths.nickname]) {
    await page.locator(`a[href="${path}"]`).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(path);
  }
  await expect(notice(page)).toBeVisible();

  const submit = (await page.getByRole('button', { name: nicknameCopy.submit }).boundingBox())!;
  // It stands at the bottom of the screen here, or the check sees nothing.
  expect(submit.y + submit.height).toBeGreaterThan(page.viewportSize()!.height - 40);
  const pill = (await page.locator('.notice > div').boundingBox())!;
  expect(pill.y + pill.height).toBeLessThanOrEqual(submit.y);
});

test('기다림이 길어지면 안내가 뜨고, 연결되면 화면을 바꾸지 않고 사라진다', async ({ page }) => {
  await connectionGoneFor(page, 7_000);
  const asked = page.waitForRequest(RESOLVE);
  await page.goto(mePaths.hub);
  await asked;
  await expect(notice(page)).toBeVisible();
  await expect(memberName(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(notice(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});
