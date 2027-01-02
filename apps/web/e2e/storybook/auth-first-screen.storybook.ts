import { expect, test, type Page } from '@playwright/test';
import { legalLinkCopy } from '@/screens/auth/model/frameCopy';

// Login, signup and finding an account ask one thing to a screen (Owner 2026-12-28), and what every one of them ends in,
// the legal links, stands in the first screen of a phone with its browser's bars shown (Owner 2026-12-29). On a low screen
// the picture gives way first. The consents are the longest question; under these sizes they may scroll.
const QUESTIONS = [
  'auth-page-login--empty',
  'auth-page-login--failure',
  'auth-page-signup--email-request',
  'auth-page-signup--email-code',
  'auth-page-signup--consent',
  'auth-page-signup--nickname',
  'auth-page-signup--password',
  'auth-page-signup--campus-choice',
  'auth-page-signup--gender',
  'auth-page-signup--school',
  'auth-page-signup--complete',
  'auth-page-password-reset--email-request',
  'auth-page-password-reset--new-password',
  'auth-page-password-reset--complete',
  'auth-page-find-email--empty',
  'auth-page-find-email--found',
  'auth-page-find-email--found-long',
  'auth-page-two-emails--login',
  'auth-page-two-emails--start',
  'auth-page-two-emails--school-email',
  'auth-page-two-emails--signup-code-unusable',
  'auth-page-two-emails--login-email',
  'auth-page-two-emails--login-email-code',
  'auth-page-two-emails--campus-not-open',
  'auth-page-two-emails--complete-by-code',
  'auth-page-two-emails--offer',
];
const PHONES = [
  { width: 390, height: 664 },
  { width: 360, height: 640 },
];

/** How far the page, or anything drawn in the question, goes past the right side: the frame clips what does. */
const pastTheSide = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const drawn = [...document.querySelectorAll('main, main *, footer *')].filter((part) =>
      part.checkVisibility(),
    );
    const ends = drawn.map((part) => part.getBoundingClientRect().right);
    return Math.ceil(Math.max(document.documentElement.scrollWidth, ...ends)) - width;
  });

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await expect(page.locator('#storybook-root h1')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const viewport of PHONES) {
  for (const id of QUESTIONS) {
    test(`${id} is all in the first screen at ${viewport.width}×${viewport.height}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await openStory(page, id);
      for (const name of [legalLinkCopy.terms, legalLinkCopy.privacy]) {
        const link = page.getByRole('navigation', { name: legalLinkCopy.name }).getByRole('link', {
          name,
        });
        await expect(link).toBeInViewport({ ratio: 1 });
      }
      const down = await page.evaluate(
        () => document.documentElement.scrollHeight - window.innerHeight,
      );
      expect(down).toBeLessThanOrEqual(0);
      expect(await pastTheSide(page)).toBeLessThanOrEqual(0);
    });
  }
}

// A question comes in from the side it lies on. A page made wider by it is drawn smaller on a phone for that moment.
test('a question coming in from the side does not widen the page', async ({ page }) => {
  await page.setViewportSize(PHONES[0]!);
  await openStory(page, 'auth-page-signup--password');
  const across = await page.locator('main').evaluate((question) => {
    question.style.translate = '4rem';
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(across).toBeLessThanOrEqual(0);
});

// Reflow at 320 wide (WCAG 1.4.10): the page scrolls down only.
for (const id of QUESTIONS) {
  test(`${id} does not scroll sideways at 320 wide`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openStory(page, id);
    expect(await pastTheSide(page)).toBeLessThanOrEqual(0);
  });
}

// From lg the question stands on a panel over the picture, one size from step to step (Owner 2027-01-02).
test.describe('the panel over the picture', () => {
  const panel = (page: Page) => page.locator('[data-notice-column]');

  test('has one size from step to step', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const id of [
      'auth-page-login--empty',
      'auth-page-signup--email-request',
      'auth-page-signup--nickname',
      'auth-page-signup--complete',
      'auth-page-password-reset--new-password',
    ]) {
      await openStory(page, id);
      const box = (await panel(page).boundingBox())!;
      expect([box.x, box.y, box.height].map(Math.round), id).toEqual([24, 24, 852]);
      // 42vw, which counts a scrollbar in where the page has one.
      expect(Math.abs(box.width - 1440 * 0.42), id).toBeLessThanOrEqual(1);
    }
  });

  for (const width of [1024, 1440, 1920, 2560]) {
    test(`has the notice of a poor connection in its middle at ${width} wide`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openStory(page, 'auth-page-login--empty');
      const middle = await page.evaluate(() => {
        const notice = document.createElement('div');
        notice.className = 'notice fixed inset-x-0 flex justify-center';
        notice.dataset.shown = '';
        notice.innerHTML = '<div style="width: 200px; height: 44px"></div>';
        document.body.append(notice);
        const { left, width: wide } = notice.firstElementChild!.getBoundingClientRect();
        return left + wide / 2;
      });
      const box = (await panel(page).boundingBox())!;
      expect(Math.abs(middle - (box.x + box.width / 2))).toBeLessThanOrEqual(8);
    });
  }

  // The bears grow with the picture's width, so a wide, low window brought them up to the words.
  for (const [width, height] of [
    [1536, 730],
    [1920, 800],
    [2560, 945],
  ] as const) {
    test(`keeps the bears under the words beside it at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openStory(page, 'auth-page-login--empty');
      const words = (await page.locator('aside p').last().boundingBox())!;
      const picture = (await page.locator('aside img').boundingBox())!;
      // Held to the bottom, the painting has the top of the headphones 43% of its width above its foot.
      const bears = picture.y + picture.height - picture.width * 0.43;
      expect(words.y + words.height).toBeLessThanOrEqual(bears);
    });
  }

  test('leaves the words beside it room when the page enlarges its text', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openStory(page, 'auth-page-login--empty');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    const words = (await page.locator('aside p').last().boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    expect(words.x).toBeGreaterThanOrEqual(box.x + box.width);
    expect(words.width).toBeGreaterThanOrEqual(300);
    expect(words.x + words.width).toBeLessThanOrEqual(1024);
  });
});

// Forced colors take the fills away and draw every word and icon in one color.
test.describe('in forced colors', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONES[0]!);
    await page.emulateMedia({ forcedColors: 'active' });
  });

  test('only the row picked has a check, and the bars tell how far signup is', async ({ page }) => {
    await openStory(page, 'auth-page-signup--campus-outside');
    const rows = await page
      .getByRole('radiogroup')
      .locator('label')
      .evaluateAll((all) =>
        all.map((row) => ({
          picked: row.querySelector('input')!.checked,
          check: getComputedStyle(row.querySelector('svg')!).visibility === 'visible',
        })),
      );
    expect(rows.filter(({ picked }) => picked)).toHaveLength(1);
    expect(rows.map(({ check }) => check)).toEqual(rows.map(({ picked }) => picked));

    const bars = await page
      .getByRole('listitem')
      .filter({ has: page.locator('.sr-only') })
      .evaluateAll((all) =>
        all.map((bar) => [
          bar.getAttribute('aria-current'),
          parseFloat(getComputedStyle(bar).borderTopWidth),
        ]),
      );
    const now = bars.findIndex(([current]) => current === 'step');
    expect(now).toBeGreaterThan(0);
    expect(bars.map(([, line]) => line)).toEqual(bars.map((_, at) => (at <= now ? 3 : 1)));
  });
});

// The field itself is not seen, and while the code is wrong its box keeps the line of the others.
for (const forcedColors of ['none', 'active'] as const) {
  test(`a wrong code shows where to type (forced colors: ${forcedColors})`, async ({ page }) => {
    await page.emulateMedia({ forcedColors });
    await openStory(page, 'auth-page-signup--email-code-wrong');
    const caret = page.locator('[data-caret]');
    const field = page.getByRole('textbox');
    await field.focus();
    await expect(caret).toBeVisible();
    await field.blur();
    await expect(caret).toBeHidden();
  });
}
