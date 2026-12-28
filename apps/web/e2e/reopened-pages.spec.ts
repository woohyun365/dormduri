import { setTimeout } from 'node:timers/promises';
import { AUTH_ACCOUNT_RESTRICTED_CODE, AUTH_RECONSENT_REQUIRED_CODE } from '@repo/account-contract';
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test';
import { nicknameCopy } from '@/screens/settings/model/settingsCopy';
import { mePaths } from '@/screens/settings/model/settingsPaths';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { makeCurrentUser } from '@/test/current-user';

// A page read once in this tab opens with its last values (fe.state.last-value-first), and a member who is sent away gets
// there. What the browser and Next.js draw between two pages is seen here only; which value is kept, and until when, is
// checked in src/auth/reopenedPages.test.tsx.
declare global {
  interface Window {
    /** The addresses at which a frame had a place left blank, since the last look. */
    blankAt?: string[];
    /** The addresses at which a frame's bar was without the unread count. */
    uncountedAt?: string[];
    /** The addresses at which a frame had the last member's name. */
    leftAt?: string[];
  }
}

const current = makeCurrentUser();
const session = { status: 'authenticated', user: current.user };
const { nickname } = current.displayIdentity;

/** Every read takes this long, so a page without a last value is seen blank. */
const SLOW_MS = 200;

/** One that is still waited for when the page goes is given to nobody. */
const answerAfter = (json: object, wait: number) => async (route: Route) => {
  await setTimeout(wait);
  await route.fulfill({ json }).catch(() => undefined);
};

async function answerSession(context: BrowserContext, body: object, wait = SLOW_MS) {
  await context.route('**/api/auth/session/resolve', answerAfter(body, wait));
}

const goTo = (page: Page, path: string) =>
  page.locator(`a[href="${path}"]`).filter({ visible: true }).first().click();

/** Moves within the app, as a link does, to a page no link here leads to. */
async function moveTo(page: Page, path: string) {
  await page.waitForFunction(() => 'next' in window);
  await page.evaluate((to) => {
    (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push(to);
  }, path);
}

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await context.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
  await context.route('**/api/notifications/unread-count', (route) =>
    route.fulfill({ json: { unreadCount: 3 } }),
  );
  await context.route('**/api/users/me', answerAfter(current, SLOW_MS));
  await answerSession(context, session);
});

test.describe('다시 연 화면', () => {
  test('한 번 읽은 화면 사이를 오갈 때 빈 자리도, 안 읽은 알림 수가 없는 때도 한 장면이 없다', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const look = () => {
        const blank = [...document.querySelectorAll('[data-skeleton]')].some(
          (place) => place.getClientRects().length > 0,
        );
        if (blank) (window.blankAt ??= []).push(location.pathname);
        const bell = document.querySelector('header a[href="/notifications"]');
        if (!bell?.textContent.includes('안 읽은 알림 3개'))
          (window.uncountedAt ??= []).push(location.pathname);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const read = async (path: string) => {
      await expect(page).toHaveURL(path);
      // The nickname page has it in its field.
      if (path === mePaths.nickname)
        await expect(page.getByRole('textbox', { name: nicknameCopy.label })).toHaveValue(nickname);
      else await expect(page.getByText(nickname).filter({ visible: true }).first()).toBeVisible();
      await expect(page.locator('[data-skeleton]').filter({ visible: true })).toHaveCount(0);
    };
    await page.goto(mePaths.hub);
    await read(mePaths.hub);
    // The first time is blank while it reads, or the look sees nothing.
    expect(await page.evaluate(() => window.blankAt?.length ?? 0)).toBeGreaterThan(0);
    await expect(page.locator('header a[href="/notifications"]')).toContainText('안 읽은 알림 3개');

    await page.evaluate(() => {
      delete window.blankAt;
      delete window.uncountedAt;
    });
    const steps = [
      [() => goTo(page, mePaths.profile), mePaths.profile],
      [() => goTo(page, mePaths.nickname), mePaths.nickname],
      [() => page.goBack(), mePaths.profile],
      [() => page.goBack(), mePaths.hub],
    ] as const;
    for (const [go, path] of steps) {
      await go();
      await read(path);
      // Its own check and read come and go behind the value.
      await page.waitForTimeout(SLOW_MS * 3);
    }
    expect(await page.evaluate(() => window.blankAt ?? [])).toEqual([]);
    expect(await page.evaluate(() => window.uncountedAt ?? [])).toEqual([]);
  });

  test('다른 탭에서 로그아웃하면 이 탭의 다음 화면에 앞 회원의 값이 한 장면도 없다', async ({
    page,
    context,
  }) => {
    await page.goto(mePaths.hub);
    await expect(page.getByText(nickname).first()).toBeVisible();
    const other = await context.newPage();
    await other.goto(servicePaths.settings);
    await expect(other.getByText(current.user.email).first()).toBeVisible();

    // Whoever is signed in next: their own values never come, so only what is left of the last member could show.
    await answerSession(context, {
      status: 'authenticated',
      user: { ...current.user, id: 'next' },
    });
    await context.route('**/api/users/me', () => undefined);
    await context.route('**/api/auth/logout', (route) =>
      route.fulfill({ json: { success: true } }),
    );
    await other.getByRole('button', { name: '로그아웃' }).first().click();
    await expect(other).not.toHaveURL(servicePaths.settings);

    await page.evaluate((name) => {
      const look = () => {
        if (location.pathname !== '/me' && document.body.innerText.includes(name))
          (window.leftAt ??= []).push(location.pathname);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    }, nickname);
    await goTo(page, mePaths.profile);
    await expect(page).toHaveURL(mePaths.profile);
    await expect(page.locator('[data-skeleton]').first()).toBeAttached();
    await page.waitForTimeout(SLOW_MS * 3);
    expect(await page.evaluate(() => window.leftAt ?? [])).toEqual([]);
  });
});

// The open list holds a history entry of its own. The browser's way back over it used to call off the move to the other
// page, and the member was left with an empty one.
test.describe('고르는 목록을 펼친 채 다른 화면으로 보내질 때', () => {
  const list = (page: Page) =>
    page.locator('main [role="combobox"], main [aria-haspopup="listbox"]');
  const isHeld = (page: Page) =>
    page.evaluate(() => 'dormduriWindow' in ((history.state as object | null) ?? {}));

  for (const [what, answer, to] of [
    ['접속이 끝났으면 로그인', { status: 'unauthenticated' }, /\/login/],
    ['재동의가 필요하면 재동의', { ...session, reconsentRequired: true }, /\/reconsent/],
    ['정지되었으면 이용 제한', { ...session, restriction: { status: 'BANNED' } }, /\/restricted/],
  ] as const) {
    for (const [name, path] of [
      ['새 문의', servicePaths.newInquiry],
      ['단과대 고치기', mePaths.college],
    ] as const) {
      // A new inquiry stays open to a suspended member (AU-R164).
      if ('restriction' in answer && path === servicePaths.newInquiry) continue;
      test(`${name}에서 ${what} 화면이 열린다`, async ({ page, context }) => {
        // The page's values are kept from here, so its list can be opened before its own check answers.
        await page.goto(mePaths.hub);
        await expect(page.getByText(nickname).first()).toBeVisible();
        await answerSession(context, answer, 1_500);
        await moveTo(page, path);
        await expect(page).toHaveURL(path);
        await list(page).first().click();
        await expect.poll(() => isHeld(page)).toBe(true);

        await expect(page).toHaveURL(to);
        await expect(page.locator('h1')).toBeVisible();
      });
    }
  }

  // The check says signed in, and then the page's own read is refused.
  for (const [what, status, body, to] of [
    ['접속이 끝났으면 로그인', 401, {}, /\/login/],
    ['재동의가 필요하면 재동의', 403, { code: AUTH_RECONSENT_REQUIRED_CODE }, /\/reconsent/],
    ['정지되었으면 이용 제한', 403, { code: AUTH_ACCOUNT_RESTRICTED_CODE }, /\/restricted/],
  ] as const) {
    test(`단과대 고치기에서 읽기가 거부되고 ${what} 화면이 열린다`, async ({ page, context }) => {
      await page.goto(mePaths.hub);
      await expect(page.getByText(nickname).first()).toBeVisible();
      await context.route('**/api/users/me', async (route) => {
        await setTimeout(1_500);
        if (status === 401) await answerSession(context, { status: 'unauthenticated' });
        await route.fulfill({ status, json: body }).catch(() => undefined);
      });
      await moveTo(page, mePaths.college);
      await expect(page).toHaveURL(mePaths.college);
      await list(page).first().click();
      await expect.poll(() => isHeld(page)).toBe(true);

      await expect(page).toHaveURL(to);
      await expect(page.locator('h1')).toBeVisible();
    });
  }
});
