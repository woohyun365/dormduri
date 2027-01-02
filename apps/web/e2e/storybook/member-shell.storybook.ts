import { expect, test, type Page } from '@playwright/test';

// The frame of the five tabs (screens/ui/shell): where the tabs stand at each width, that their names are whole on the
// smallest phone and with large text, and that nothing the keyboard goes to stands under the bar or the dock.
const SHELL = 'ui-membershell';
const NAMES = ['홈', '찾기', '대화', '이야기', '프로필'];

async function open(page: Page, story: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${story}&viewMode=story`);
  await expect(page.locator('#storybook-root header a').first()).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

// Chromium goes on with the old size in a container query until the next resize, so the text is enlarged before the page is
// drawn.
const enlarge = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });

const tabs = (page: Page) => page.locator('nav[aria-label="주요 화면"]:visible');
const scrollToEnd = (page: Page) =>
  page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));

// The sizes are set here, so one project measures them all: the phone, whose scrollbar takes no room.
test.skip(({ isMobile }) => !isMobile, 'measured in mobile-chromium');

for (const text of ['100%', '200%']) {
  test(`every tab shows its whole name and is large enough to press with the text at ${text}`, async ({
    page,
  }) => {
    if (text === '200%') await enlarge(page);
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [834, 1112],
      [1024, 768],
      [1280, 800],
    ] as const) {
      await open(page, `${SHELL}--waiting`, width, height);
      await expect(tabs(page)).toHaveCount(1);
      const names = await tabs(page)
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => {
            const name = [...link.children].find(
              (part) => part.textContent && !part.matches('.sr-only, [aria-hidden]'),
            )!;
            const words = document.createRange();
            words.selectNodeContents(name);
            const box = words.getBoundingClientRect();
            const place = link.getBoundingClientRect();
            return {
              name: name.textContent,
              lines: words.getClientRects().length,
              whole: box.left >= place.left && box.right <= place.right,
              press: Math.min(place.width, place.height) >= 44,
              inside: place.left >= 0 && place.right <= window.innerWidth,
            };
          }),
        );
      expect(names, `at ${width}px`).toEqual(
        NAMES.map((name) => ({ name, lines: 1, whole: true, press: true, inside: true })),
      );
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        `at ${width}px`,
      ).toBeLessThanOrEqual(0);
    }
  });
}

test('the tabs float over the foot of the screen under 1024px and stand in the bar from it', async ({
  page,
}) => {
  for (const [width, height, place] of [
    [390, 844, 'dock'],
    [1023, 768, 'dock'],
    [1024, 768, 'bar'],
  ] as const) {
    await open(page, `${SHELL}--long`, width, height);
    for (const move of [async () => undefined, scrollToEnd]) {
      await move(page);
      const box = (await tabs(page).boundingBox())!;
      if (place === 'dock') expect(box.y + box.height, `at ${width}px`).toBe(height - 12);
      else expect(box.y, `at ${width}px`).toBe(16);
      expect(Math.abs(box.x * 2 + box.width - width), `at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
});

test('a page opened from a tab has no dock on a phone and keeps the tabs in the bar', async ({
  page,
}) => {
  await open(page, `${SHELL}--inside`, 390, 844);
  await expect(tabs(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(tabs(page)).toHaveCount(1);
});

test('the logo stands where the bar of the other pages has it', async ({ page }) => {
  for (const width of [390, 768, 1280, 1920]) {
    const places: number[] = [];
    for (const story of ['settings-page-me--hub', `${SHELL}--home`]) {
      await open(page, story, width, 900);
      places.push((await page.locator('#storybook-root header a').first().boundingBox())!.x);
    }
    expect(places[1], `at ${width}px`).toBe(places[0]);
  }
});

test('the dock stands clear of a phone’s home indicator', async ({ page }) => {
  await open(page, `${SHELL}--long`, 390, 844);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
  await expect
    .poll(async () => {
      const box = (await tabs(page).boundingBox())!;
      return box.y + box.height;
    })
    .toBe(844 - 34);
});

test('the keyboard never stands under the bar or the dock, and the page ends over the dock', async ({
  page,
}) => {
  for (const [width, height] of [
    [390, 600],
    [1280, 600],
  ] as const) {
    await open(page, `${SHELL}--long`, width, height);
    // Every line is made a stop of the keyboard.
    const hidden = await page.evaluate(async () => {
      const root = document.querySelector('#storybook-root')!;
      const bar = root.querySelector('header')!;
      const dock = root.querySelector('.tab-dock > nav')!;
      const lines = [...root.querySelectorAll<HTMLElement>('main p')];
      const found: string[] = [];
      document.documentElement.style.scrollBehavior = 'auto';
      for (const line of lines) line.tabIndex = 0;
      for (const line of [...lines, ...lines.toReversed()]) {
        line.focus();
        await new Promise(requestAnimationFrame);
        const { top, bottom } = line.getBoundingClientRect();
        const floor = dock.checkVisibility()
          ? dock.getBoundingClientRect().top
          : window.innerHeight;
        if (top < bar.getBoundingClientRect().bottom || bottom > floor)
          found.push(line.textContent);
      }
      return found;
    });
    expect(hidden, `at ${width}px`).toEqual([]);
  }
});

test('a low window scrolls the bar and the dock with the page', async ({ page }) => {
  await open(page, `${SHELL}--long`, 844, 390);
  expect((await tabs(page).boundingBox())!.y).toBeGreaterThan(390);
  await page.evaluate(() => window.scrollTo({ top: 300, behavior: 'instant' }));
  const bar = (await page.locator('#storybook-root header').boundingBox())!;
  expect(bar.y + bar.height).toBeLessThan(0);
});
