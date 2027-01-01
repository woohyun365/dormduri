import { expect, test, type Page } from '@playwright/test';
import { badgeFit, lostWords, pageOverflow, pageStories, pastScreen } from './large-text-measures';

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

    test('the number of unread notifications stays within its badge', async ({ page }) => {
      await openStory(page, 'settings-page-me--hub-light');
      expect(await badgeFit(page)).toEqual(['3', '9+']);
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

// The focus is on an answer, the last thing in the window.
for (const { viewport, scrolls } of [
  { viewport: { width: 393, height: 659 }, scrolls: 'its list' },
  { viewport: { width: 320, height: 568 }, scrolls: 'all of it' },
]) {
  test(`a question with a list opens at its title and scrolls ${scrolls} at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'account-page-delete--confirming');
    const question = page.getByRole('alertdialog');
    const answers = question.getByRole('button');
    await expect(answers.first()).toBeFocused();
    await expect(question.getByRole('heading')).toBeInViewport({ ratio: 1 });
    const last = answers.last();
    if (scrolls === 'its list') await expect(last).toBeInViewport({ ratio: 1 });
    else {
      await expect(last).not.toBeInViewport();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport({ ratio: 1 });
    }
  });
}

// A 320px screen whose scrollbar takes its own room (15px) is the narrowest a question gets.
test('a title keeps to its column beside a scrollbar', async ({ page }) => {
  await page.setViewportSize({ width: 305, height: 568 });
  for (const id of QUESTIONS.filter((id) => id !== 'auth-page-reconsent--light')) {
    await openStory(page, id);
    const title = page.locator('#storybook-root h1');
    await expect(title).toBeVisible();
    expect(await title.evaluate((box) => box.scrollWidth - box.clientWidth), id).toBe(0);
  }
});

test.describe('every page', () => {
  // One project measures it: the phone, whose scrollbar takes no room of the screen on any system.
  test.skip(({ isMobile }) => !isMobile, 'measured in mobile-chromium');
  // Where the words stand is the same at every density, and this one is the quickest to draw.
  test.use({ deviceScaleFactor: 1 });

  for (const [title, stories] of pageStories) {
    test(`${title} keeps every word within a phone with the browser's text at 200%`, async ({
      page,
    }) => {
      // Every state of the page, each at both widths.
      test.slow();
      for (const { id } of stories) {
        await page.setViewportSize(PHONES[0]!);
        await openStory(page, id);
        for (const viewport of PHONES) {
          await page.setViewportSize(viewport);
          expect(await pastScreen(page), `${id} at ${viewport.width}px`).toEqual([]);
        }
      }
    });
  }
});

// The largest words grow no further than a word of seven letters fits in a line (phone-fit in utilities.css).
test('the title of a page breaks no word in its middle', async ({ page, isMobile }) => {
  // The scrollbar of a computer takes 15px of these 320 on some systems.
  test.skip(!isMobile, 'measured in mobile-chromium');
  await page.setViewportSize(PHONES[0]!);
  for (const id of [
    'safety-page-restricted--suspended',
    'account-page-delete--done',
    'legal-page--privacy-version-not-found',
    'landing-page--default',
  ]) {
    await openStory(page, id);
    const title = page.locator('#storybook-root h1');
    await expect(title).toBeVisible();
    const broken = await title.evaluate((heading) => {
      const found: string[] = [];
      const words = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      while (words.nextNode()) {
        for (const { 0: word, index } of (words.currentNode as Text).data.matchAll(/\S+/gu)) {
          const range = document.createRange();
          range.setStart(words.currentNode, index);
          range.setEnd(words.currentNode, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) {
            found.push(word);
          }
        }
      }
      return found;
    });
    expect(broken, id).toEqual([]);
  }
});
