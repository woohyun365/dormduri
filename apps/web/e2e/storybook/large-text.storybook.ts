import { expect, test, type Page } from '@playwright/test';

// Phones with the browser's text at 200%: the words grow and the bar, the bands and the window over the screen keep the
// spacing, icons and buttons of 100% (data-spacing="steady"), so nothing is pushed out of the screen.
test.use({ launchOptions: { args: ['--blink-settings=defaultFontSize=32'] } });

const PHONES = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
];

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await expect(page.locator('#storybook-root > *').first()).toBeAttached();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
    '32px',
  );
}

// Every way of asking in login, signup, finding an account and reconsent.
const QUESTIONS = [
  'auth-page-login--failure',
  'auth-page-signup--email-request',
  'auth-page-signup--email-code-wrong',
  'auth-page-signup--consent',
  'auth-page-signup--nickname',
  'auth-page-signup--password',
  'auth-page-signup--campus-outside',
  'auth-page-signup--school',
  'auth-page-signup--complete',
  'auth-page-password-reset--new-password',
  'auth-page-find-email--found-long',
  'auth-page-reconsent--light',
];

/** The words and icons drawn past the right side, where the frame clips them, and the words drawn over others. */
const lostWords = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const root = document.querySelector('#storybook-root')!;
    const cut: string[] = [];
    const drawn: { text: string; line: DOMRect }[] = [];
    const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode as Text;
      const holder = text.parentElement!;
      if (!text.data.trim() || !holder.checkVisibility() || holder.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (line.right > width + 0.5) cut.push(text.data);
        // Lines of a tight title touch, so only a deep overlap is one.
        const over = drawn.find(
          ({ line: other }) =>
            Math.min(line.right, other.right) - Math.max(line.left, other.left) > 2 &&
            Math.min(line.bottom, other.bottom) - Math.max(line.top, other.top) > line.height / 3,
        );
        if (over) cut.push(`${text.data} over ${over.text}`);
        drawn.push({ text: text.data, line });
      }
    }
    for (const icon of root.querySelectorAll('svg')) {
      if (icon.checkVisibility() && icon.getBoundingClientRect().right > width + 0.5) {
        cut.push(icon.getAttribute('class') ?? 'svg');
      }
    }
    return cut;
  });

const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const viewport of PHONES) {
  test.describe(`text at 200% at ${viewport.width}×${viewport.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
    });

    test('the bar, the revision band and the notice band stay within the screen', async ({
      page,
    }) => {
      await openStory(page, 'notices-page-onpages--arrival-with-revision');
      const band = page.getByRole('region', { name: '공지', exact: true });
      await expect(band).toBeVisible();
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      const close = await band.getByRole('button').boundingBox();
      expect(close).toMatchObject({ width: 44, height: 44 });
      expect(close!.x + close!.width).toBeLessThanOrEqual(viewport.width);
    });

    test('no word or icon of a question is cut at the side or drawn over another', async ({
      page,
    }) => {
      for (const id of QUESTIONS) {
        await openStory(page, id);
        await expect(page.locator('#storybook-root h1')).toBeVisible();
        expect(await lostWords(page), id).toEqual([]);
        expect(await pageOverflow(page), id).toBeLessThanOrEqual(0);
      }
    });

    test('the way up over a title stays within the screen', async ({ page }) => {
      for (const id of [
        'settings-page-nickname--default',
        'safety-page-reportdetail--received',
        'support-page-inquirydetail--resolved',
      ]) {
        await openStory(page, id);
        const trail = page.getByRole('navigation', { name: '현재 위치' });
        await expect(trail).toBeVisible();
        const [wide, room] = await trail.evaluate((nav) => [nav.scrollWidth, nav.clientWidth]);
        expect(wide, id).toBeLessThanOrEqual(room!);
        expect(await pageOverflow(page), id).toBeLessThanOrEqual(0);
      }
    });

    test('a question over the screen shows every word and both answers', async ({ page }) => {
      for (const id of [
        'account-page-devices--confirm',
        'account-page-devices--others-confirm',
        'auth-page-signup--exit-confirm',
        'safety-page-blocks--asking',
        'settings-page-college--confirm',
        'settings-page-recovery-email--confirm-delete',
      ]) {
        await openStory(page, id);
        const question = page.getByRole('alertdialog');
        await expect(question, id).toBeVisible();
        // A question longer than a small phone scrolls as a whole, never to the side.
        expect(await question.evaluate((layer) => layer.scrollWidth - layer.clientWidth), id).toBe(
          0,
        );
        for (const words of await question.locator('h2, p:not(.sr-only), button').all()) {
          await words.scrollIntoViewIfNeeded();
          await expect(words, id).toBeInViewport({ ratio: 1 });
          expect(await words.evaluate((box) => box.scrollWidth - box.clientWidth), id).toBe(0);
        }
        // Side by side or one under the other, the answers are as wide as each other.
        const answers = question.locator('.answer-row').getByRole('button');
        const [keep, go] = [
          (await answers.first().boundingBox())!,
          (await answers.last().boundingBox())!,
        ];
        expect(Math.abs(keep.width - go.width), id).toBeLessThanOrEqual(0.5);
      }
    });

    test('the notice window leaves most of its height to the text', async ({ page }) => {
      // The second of two: its row has all three buttons.
      await openStory(page, 'notices-page-onpages--arrival-window-second');
      const notice = page.getByRole('dialog');
      const text = notice.getByRole('region');
      await expect(text).toBeVisible();
      expect(await text.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThanOrEqual(
        0,
      );
      const [textHeight, windowHeight] = await text.evaluate((box) => [
        box.getBoundingClientRect().height,
        box.parentElement!.getBoundingClientRect().height,
      ]);
      expect(textHeight! / windowHeight!).toBeGreaterThan(0.6);
      for (const button of await notice.getByRole('button').all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
      }
    });

    test('the corners of the notice window cut no button or its focus ring', async ({ page }) => {
      await openStory(page, 'notices-page-onpages--arrival-window-second');
      const notice = page.getByRole('dialog');
      await expect(notice.getByRole('region')).toBeVisible();
      const over = await notice.evaluate((layer) => {
        const box = layer.firstElementChild!;
        const [frame, corner] = [
          box.getBoundingClientRect(),
          parseFloat(getComputedStyle(box).borderTopLeftRadius),
        ];
        // How far the focus ring's round corner goes past the window's at each of the four, for every button.
        return [...box.querySelectorAll('button')].flatMap((button) => {
          button.focus();
          const { outlineStyle, outlineOffset, outlineWidth } = getComputedStyle(button);
          if (outlineStyle !== 'solid') return [Infinity];
          const ring = Math.max(0, parseFloat(outlineOffset) + parseFloat(outlineWidth));
          const own = button.getBoundingClientRect();
          const round = Math.min(
            parseFloat(getComputedStyle(button).borderTopLeftRadius),
            own.height / 2,
          );
          const sides = [own.left - frame.left, frame.right - own.right];
          const ends = [own.top - frame.top, frame.bottom - own.bottom];
          return sides.flatMap((side) =>
            ends.map((end) => {
              const [x, y] = [corner - (side + round), corner - (end + round)];
              const past = Math.hypot(Math.max(x, 0), Math.max(y, 0)) + round + ring - corner;
              return Math.max(ring - side, ring - end, x > 0 && y > 0 ? past : -1);
            }),
          );
        });
      });
      expect(over.length).toBeGreaterThan(0);
      expect(Math.max(...over)).toBeLessThanOrEqual(0.5);
    });
  });
}
