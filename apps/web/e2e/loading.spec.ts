import { expect, test, type Page } from '@playwright/test';
import {
  faqCategoryPath,
  inquiryPath,
  noticePath,
  servicePaths,
} from '@/screens/ui/model/servicePaths';
import { supportCategoryLabels } from '@/screens/support/model/supportCopy';
import { makeCurrentUser } from '@/test/current-user';

// What a page shows while it reads (fe.ds.loading-skeleton): the blank box for a quick read, bars that do not flash for a
// longer one, a ring instead of them for a list that may turn out empty (the notices here), what was read fading into the
// place of either once seen, and the list before while another kind is read. The session check has no login unless a test
// gives it one.
const notice = (id: string) => ({
  id,
  title: `공지 ${id}`,
  summary: `공지 ${id} 요약`,
  severity: 'WARNING',
  publishedAt: '2026-12-20T00:00:00.000Z',
  expiresAt: null,
  maintenanceStartsAt: null,
  maintenanceEndsAt: null,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
});
const answer = (id: string) => ({
  json: { items: [notice(id)], pageInfo: { hasNextPage: false, nextCursor: null } },
});

const faq = {
  items: [{ id: 'q1', category: 'ACCOUNT', question: '질문', answer: '첫 줄\n둘째 줄\n셋째 줄' }],
};

const inquiry = {
  ticket: {
    id: 't1',
    category: 'ACCOUNT',
    subject: '문의 t1',
    status: 'OPEN',
    relatedEntityId: null,
    appealCategory: null,
    emailReplyConsent: false,
    lastMessageAt: '2026-12-20T00:00:00.000Z',
    closedAt: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
  },
  messages: [
    {
      id: 'm1',
      ticketId: 't1',
      senderType: 'USER',
      createdAt: '2026-12-20T00:00:00.000Z',
      body: '문의 본문',
    },
  ],
};

declare global {
  interface Window {
    /** When a skeleton was first and last seen, by the page's clock. */
    seen?: { first: number; last: number };
    /** A skeleton was on the page and none was visible, after one had been. */
    blinked?: boolean;
    /** What each fade of the page did: how long it took, and whether the header took a press meanwhile. */
    fades?: { duration: number; pressed: boolean }[];
    /** How many times the page was asked to fade. */
    moved?: number;
    /** A skeleton was on the page, seen or not. */
    blank?: boolean;
  }
}

async function watchSkeletons(page: Page) {
  await page.addInitScript(() => {
    const look = () => {
      const seen = [...document.querySelectorAll('[data-skeleton]')].some(
        (element) => Number(getComputedStyle(element).opacity) > 0,
      );
      const now = performance.now();
      if (seen) window.seen = { first: window.seen?.first ?? now, last: now };
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

/** The member's own page, whose card has bars and a spot and is never answered here. */
async function openMe(page: Page, baseURL: string | undefined) {
  await page.context().addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
  await page.route('**/api/auth/session/resolve', (route) =>
    route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
  );
  await page.route('**/api/users/me', () => undefined);
  await page.goto(servicePaths.me);
}

/** Counts how many times the page is asked to fade. */
const countMoves = (page: Page) =>
  page.addInitScript(() => {
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (change) => {
      window.moved = (window.moved ?? 0) + 1;
      return start(change);
    };
  });

/** From now on: whether a place was blank, and how many times the page was asked to fade. */
const watchMoves = (page: Page) =>
  page.evaluate(() => {
    window.moved = 0;
    window.blank = false;
    new MutationObserver(() => {
      window.blank ||= document.querySelector('[data-skeleton]') !== null;
    }).observe(document, { childList: true, subtree: true });
  });

/** The list answers once the skeleton has been on the page for `wait`. */
async function answerAfter(page: Page, wait: number) {
  await page.route('**/api/notices?*', async (route) => {
    await page.locator('[data-skeleton]').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(wait);
    await route.fulfill(answer('a'));
  });
}

test.describe('불러오는 동안', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
    await watchSkeletons(page);
  });

  // The wait is the skeleton's own: its animations are held at a moment around it, so no clock decides.
  test('빈 상자는 처음부터, 막대와 점은 0.5초가 지나야 보인다', async ({ page, baseURL }) => {
    await openMe(page, baseURL);
    await expect(page.locator('main div:has(> [data-skeleton])').first()).toHaveCSS('opacity', '1');
    await expectWait(page, ['.skeleton-bar', '.skeleton-spot']);
  });

  // Owner 2026-12-28: rows drawn first and then a dashed box saying there are none read as two different pages.
  test('비어 있을 수 있는 목록은 상자도 줄도 없이 비어 있다가 0.5초가 지나야 원이 보인다', async ({
    page,
  }) => {
    await page.route('**/api/notices?*', () => undefined);
    await page.goto(servicePaths.notices);
    await expectWait(page, ['.skeleton-ring']);
    await expect(page.locator('main [data-skeleton]')).toHaveCount(1);
    await expect(page.locator('main ul:not(nav ul)')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: '공지 종류' })).toBeVisible();
  });

  test('원은 읽는 동안 돌고, 동작 줄이기에서는 가만히 있다', async ({ page }) => {
    await page.route('**/api/notices?*', () => undefined);
    for (const [reducedMotion, turned] of [
      ['no-preference', '90deg'],
      ['reduce', 'none'],
    ] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(servicePaths.notices);
      const drawn = await page.locator('.skeleton-ring').evaluate((element) => {
        for (const animation of element.getAnimations()) {
          animation.pause();
          animation.currentTime = 60_250;
        }
        const { opacity, rotate } = getComputedStyle(element);
        return { opacity, rotate };
      });
      expect(drawn, reducedMotion).toEqual({ opacity: '1', rotate: turned });
    }
  });

  async function expectWait(page: Page, utilities: readonly string[]) {
    for (const utility of utilities) {
      const at = (ms: number) =>
        page
          .locator(utility)
          .first()
          .evaluate((element, time) => {
            const animations = element.getAnimations();
            if (animations.length === 0) throw new Error('no animation');
            for (const animation of animations) {
              animation.pause();
              animation.currentTime = time;
            }
            return Number(getComputedStyle(element).opacity);
          }, ms);
      expect(await at(490), utility).toBe(0);
      expect(await at(530), utility).toBeGreaterThan(0);
    }
  }

  // The glow comes back to where it rests every two seconds until the read ends; every bar and spot starts it together.
  test('막대와 점은 함께 밝아졌다 돌아오고, 동작 줄이기에서는 가만히 있다', async ({
    page,
    baseURL,
  }) => {
    const opacities = (ms: number) =>
      page.locator('[data-skeleton]').evaluateAll((elements, time) => {
        const all = elements.map((element) => {
          for (const animation of element.getAnimations()) {
            animation.pause();
            animation.currentTime = time;
          }
          return Number(getComputedStyle(element).opacity);
        });
        return [...new Set(all)];
      }, ms);
    for (const [reducedMotion, top] of [
      ['no-preference', 1],
      ['reduce', 0.5],
    ] as const) {
      await page.emulateMedia({ reducedMotion });
      await openMe(page, baseURL);
      await expect(page.locator('.skeleton-spot').first()).toBeAttached();
      expect(await opacities(700), reducedMotion).toEqual([0.5]);
      expect(await opacities(1_700), reducedMotion).toEqual([top]);
      expect(await opacities(2_700), reducedMotion).toEqual([0.5]);
      expect(await opacities(61_700), reducedMotion).toEqual([top]);
    }
  });

  test('바로 끝난 읽기는 자리를 보이지 않는다', async ({ page }) => {
    await page.route('**/api/notices?*', (route) => route.fulfill(answer('a')));
    // The page is on screen and its code cached, so the wait is the read's alone.
    await page.goto(servicePaths.notices);
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    await page.evaluate(() => delete window.seen);
    await page.getByRole('navigation', { name: '공지 종류' }).getByRole('link').nth(1).click();
    await expect(page).toHaveURL(/severity=/);
    await expect(page.locator('[aria-busy="false"]')).toBeVisible();
    expect(await page.evaluate(() => window.seen ?? null)).toBeNull();
  });

  test('보인 자리는 깜빡이지 않고 잠시 머문 뒤 목록으로 바뀐다', async ({ page }) => {
    await answerAfter(page, 580);
    await page.goto(servicePaths.notices);
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    await expect(page.locator('[data-skeleton]')).toHaveCount(0);
    const seen = await page.evaluate(() => window.seen);
    expect(seen).toBeDefined();
    // A frame or two are lost at either end.
    expect(seen!.last - seen!.first).toBeGreaterThan(240);
  });

  // Owner 2026-12-26: moving between screens must not animate while the network is quick. The bars wait far longer here than
  // any read takes, so no clock decides that none was seen.
  test('막대가 보이기 전에 읽은 글은 화면을 옮겨도 움직임 없이 놓인다', async ({ page }) => {
    await page.route('**/api/notices?*', (route) => route.fulfill(answer('a')));
    await page.route('**/api/notices/a', (route) =>
      route.fulfill({ json: { notice: { ...notice('a'), body: '공지 a 본문' } } }),
    );
    await countMoves(page);
    await page.goto(servicePaths.notices);
    await page.addStyleTag({ content: '[data-skeleton] { animation-delay: 60s !important; }' });
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    await watchMoves(page);
    await page.getByRole('link', { name: /공지 a/ }).click();
    await expect(page).toHaveURL(noticePath('a'));
    await expect(page.getByText('공지 a 본문')).toBeVisible();
    await expect(page.locator('[data-skeleton]')).toHaveCount(0);
    // This notice was not read before, and its answer took the blank place at once.
    expect(await page.evaluate(() => [window.blank, window.moved])).toEqual([true, 0]);
  });

  // The help center's front page read the same questions (fe.state.last-value-first).
  test('앞 화면에서 읽은 글은 빈 자리도 움직임도 없이 다음 화면에 있다', async ({ page }) => {
    let reads = 0;
    await page.route('**/api/support/faq*', (route) => {
      reads += 1;
      return route.fulfill({ json: faq });
    });
    await countMoves(page);
    await page.goto(servicePaths.support);
    await expect(page.locator('main details').first()).toBeVisible();
    const before = reads;
    await watchMoves(page);
    const topic = faqCategoryPath('ACCOUNT');
    const link = page.locator(`a[href="${topic}"]`);
    // On a phone the topics are a list that opens from the one shown.
    if (await link.isVisible()) await link.click();
    else {
      await page.locator('main [aria-haspopup="listbox"]').click();
      await page.getByRole('option', { name: supportCategoryLabels.ACCOUNT }).click();
    }
    await expect(page).toHaveURL(topic);
    await expect(page.locator('main details').first()).toBeVisible();
    // It is read anew all the same, behind them.
    await expect.poll(() => reads).toBe(before + 1);
    expect(await page.evaluate(() => [window.blank, window.moved])).toEqual([false, 0]);
  });

  // Safari and Firefox draw it at once where they cannot fade a page; every browser of this suite can.
  for (const [reducedMotion, duration] of [
    ['no-preference', 200],
    ['reduce', 0],
  ] as const)
    test(`읽은 글은 보인 막대 자리에 ${duration}ms 동안 나타난다(${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(() => {
        const start = document.startViewTransition.bind(document);
        document.startViewTransition = (change) => {
          const fade = start(change);
          void fade.ready.then(() => {
            const link = document.querySelector('header a')!;
            const { left, top, width, height } = link.getBoundingClientRect();
            const under = document.elementFromPoint(left + width / 2, top + height / 2);
            const [animation] = document
              .getAnimations()
              .filter(
                ({ effect }) =>
                  effect instanceof KeyframeEffect &&
                  effect.pseudoElement === '::view-transition-new(main)',
              );
            (window.fades ??= []).push({
              duration: Number(animation?.effect?.getComputedTiming().duration ?? 0),
              pressed: link.contains(under),
            });
          });
          return fade;
        };
      });
      await answerAfter(page, 580);
      await page.goto(servicePaths.notices);
      await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => window.fades))
        .toEqual([{ duration, pressed: true }]);
    });

  // An inquiry answers while the list beside it, which a wide window has, is still read.
  test('한 읽기가 끝나도 아직 읽는 자리는 사라졌다 나타나지 않는다', async ({
    page,
    context,
    baseURL,
  }) => {
    await context.addCookies([{ name: 'auth-token', value: 'e2e', url: baseURL! }]);
    await page.route('**/api/auth/session/resolve', (route) =>
      route.fulfill({ json: { status: 'authenticated', user: makeCurrentUser().user } }),
    );
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.route('**/api/support/tickets*', () => undefined);
    await page.route('**/api/support/tickets/t1', async (route) => {
      await page.waitForTimeout(900);
      await route.fulfill({ json: inquiry });
    });
    await page.addInitScript(() => {
      const look = () => {
        const all = [...document.querySelectorAll('[data-skeleton]')];
        const seen = all.some((element) => Number(getComputedStyle(element).opacity) > 0);
        if (window.seen && all.length > 0 && !seen) window.blinked = true;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await page.goto(inquiryPath('t1'));
    await expect(page.getByText('문의 본문')).toBeVisible();
    await page.waitForTimeout(100);
    await expect(page.locator('[data-skeleton]').first()).toBeAttached();
    const [seen, blinked] = await page.evaluate(() => [window.seen, window.blinked]);
    expect(seen).toBeDefined();
    expect(blinked).toBeUndefined();
  });

  test('공지 종류를 바꾸면 앞 목록을 두고 바꾸고 방문 기록을 쌓지 않는다', async ({ page }) => {
    let open = () => {};
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    await page.route('**/api/notices?*', async (route) => {
      if (!route.request().url().includes('severity=')) return route.fulfill(answer('a'));
      await gate;
      return route.fulfill(answer('b'));
    });
    await page.goto(servicePaths.notices);
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    const entries = await page.evaluate(() => window.history.length);

    await page.getByRole('navigation', { name: '공지 종류' }).getByRole('link').nth(1).click();
    await expect(page.locator('[aria-busy="true"]')).toBeVisible();
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    open();
    await expect(page.getByRole('link', { name: /공지 b/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /공지 a/ })).toHaveCount(0);
    expect(await page.evaluate(() => window.history.length)).toBe(entries);
  });

  test('빈 종류에서 전체 공지로 가도 방문 기록을 쌓지 않는다', async ({ page }) => {
    await page.route('**/api/notices?*', (route) =>
      route.fulfill(
        route.request().url().includes('severity=')
          ? { json: { items: [], pageInfo: { hasNextPage: false, nextCursor: null } } }
          : answer('a'),
      ),
    );
    await page.goto(`${servicePaths.notices}?severity=CRITICAL`);
    const entries = await page.evaluate(() => window.history.length);
    await page
      .locator('main a:not(nav a)')
      .and(page.locator(`[href="${servicePaths.notices}"]`))
      .click();
    await expect(page.getByRole('link', { name: /공지 a/ })).toBeVisible();
    await expect(page).toHaveURL(servicePaths.notices);
    expect(await page.evaluate(() => window.history.length)).toBe(entries);
  });
});

test.describe('자주 묻는 질문', () => {
  const height = (page: Page) =>
    page
      .locator('main details')
      .first()
      .evaluate((element) => element.getBoundingClientRect().height);

  // The landing draws its questions with the same utility; this suite has no API to give it any.
  test('질문은 조금씩 열리고, 동작 줄이기에서는 바로 열린다', async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill({ status: 503, json: {} }));
    await page.route('**/api/support/faq*', (route) => route.fulfill({ json: faq }));
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto(servicePaths.faq);
      const summary = page.locator('main details summary').first();
      await summary.scrollIntoViewIfNeeded();
      const closed = await height(page);
      // The height of every frame from the press until it stops growing.
      const heights = await summary.evaluate(async (element) => {
        const details = element.parentElement!;
        const seen: number[] = [];
        (element as HTMLElement).click();
        const end = performance.now() + 600;
        while (performance.now() < end) {
          await new Promise(requestAnimationFrame);
          seen.push(details.getBoundingClientRect().height);
        }
        return seen;
      });
      const open = heights.at(-1)!;
      expect(open).toBeGreaterThan(closed);
      const between = heights.filter((at) => at > closed + 1 && at < open - 1);
      if (reducedMotion === 'reduce') expect(between).toEqual([]);
      else expect(between.length).toBeGreaterThan(2);
    }
  });
});
