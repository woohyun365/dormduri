import { setTimeout } from 'node:timers/promises';
import { expect, test, type Page, type Route } from '@playwright/test';
import { connectionCopy } from '@/screens/ui/model/connectionCopy';
import { mePaths } from '@/screens/settings/model/settingsPaths';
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
});

const lostScreen = (page: Page) =>
  page.getByRole('heading', { name: '로그인 상태를 확인하지 못했어요' });
const notice = (page: Page) =>
  page.getByRole('status').filter({ hasText: connectionCopy.retrying });
const memberName = (page: Page) => page.getByText(nickname).filter({ visible: true }).first();

test('연결이 잠시 끊겨도 화면이 그대로 있고 스스로 이어진다', async ({ page }) => {
  await connectionGoneFor(page, 2_000);
  await page.goto(mePaths.hub);
  await page.waitForRequest(RESOLVE);
  await setTimeout(1_000);
  await expect(lostScreen(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});

test('확인이 오래 걸려도 화면이 그대로 있다', async ({ page }) => {
  await checksTake(page, 4_500);
  await page.goto(mePaths.hub);
  await page.waitForRequest(RESOLVE);
  await setTimeout(3_500);
  await expect(lostScreen(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});

test('기다림이 길어지면 안내가 뜨고, 연결되면 화면을 바꾸지 않고 사라진다', async ({ page }) => {
  await connectionGoneFor(page, 7_000);
  await page.goto(mePaths.hub);
  await page.waitForRequest(RESOLVE);
  await expect(notice(page)).toBeVisible();
  await expect(memberName(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(notice(page)).toHaveCount(0);
  await expect(memberName(page)).toBeVisible();
});
