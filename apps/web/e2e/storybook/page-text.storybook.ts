import { expect, test, type Page } from '@playwright/test';
import { passwordRuleCopy } from '@/screens/ui/model/formCopy';
import { badgeFit, lostWords, pageOverflow, pageStories, pastScreen } from './large-text-measures';

// The page's own text at 200% while the browser's setting stays: rem doubles, and a media query in rem does not see it, so
// `large-text` does not hold the bar. The bar measures the text it is set in (service-bar in utilities.css) and the
// letter its own box. large-text.storybook.ts looks at the browser's setting.
async function openEnlarged(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${id}&viewMode=story`);
  await expect(page.locator('#storybook-root > *').first()).toBeAttached();
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

// Chromium goes on with the old size in a container query until the next resize, so what measures its own width is enlarged
// before the page is drawn.
const enlargeBeforeDrawn = (page: Page) =>
  page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });

const SCREENS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

for (const viewport of SCREENS) {
  test.describe(`the page's text at 200% at ${viewport.width}×${viewport.height}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(viewport);
    });

    test('the bar holds the logo and its four links in the screen, each large enough to press', async ({
      page,
    }) => {
      await openEnlarged(page, 'settings-page-me--hub-light');
      expect(await pageOverflow(page)).toBeLessThanOrEqual(0);
      const links = page.locator('header.service-bar a:visible, header.service-bar button:visible');
      await expect(links).toHaveCount(5);
      let end = 0;
      for (const link of await links.all()) {
        const box = (await link.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(end);
        end = box.x + box.width;
      }
      expect(end).toBeLessThanOrEqual(viewport.width);
      for (const link of (await links.all()).slice(1)) {
        const { width, height } = (await link.boundingBox())!;
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      }
    });

    test('the number of unread notifications stays within its badge', async ({ page }) => {
      await openEnlarged(page, 'settings-page-me--hub-light');
      expect(await badgeFit(page)).toEqual(['3', '9+']);
    });

    test('the found address stands on its letter, clear of the title and the buttons', async ({
      page,
    }) => {
      for (const id of ['auth-page-find-email--found', 'auth-page-find-email--found-long']) {
        await openEnlarged(page, id);
        await expect(page.locator('#storybook-root h1')).toBeVisible();
        expect(await lostWords(page), id).toEqual([]);
        expect(await pageOverflow(page), id).toBeLessThanOrEqual(0);
      }
    });
  });
}

const PHONES = SCREENS.filter(({ width }) => width < 400);
// The narrowest screen with two columns.
const COLUMNS = { width: 1024, height: 768 };

test.describe('every page', () => {
  // One project measures it: the phone, whose scrollbar takes no room of the screen on any system.
  test.skip(({ isMobile }) => !isMobile, 'measured in mobile-chromium');
  // Where the words stand is the same at every density, and this one is the quickest to draw.
  test.use({ deviceScaleFactor: 1 });

  for (const [title, stories] of pageStories) {
    test(`${title} keeps every word within the screen with its own text at 200%`, async ({
      page,
    }) => {
      // Every state of the page at both widths of a phone, and its first at the one with columns.
      test.slow();
      await enlargeBeforeDrawn(page);
      for (const { id } of stories) {
        await page.setViewportSize(PHONES[0]!);
        await page.goto(`/iframe.html?id=${id}&viewMode=story`);
        await expect(page.locator('#storybook-root > *').first()).toBeAttached();
        await page.evaluate(async () => {
          await document.fonts.ready;
        });
        expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe(
          '32px',
        );
        for (const viewport of id === stories[0]!.id ? [...PHONES, COLUMNS] : PHONES) {
          await page.setViewportSize(viewport);
          expect(await pastScreen(page), `${id} at ${viewport.width}px`).toEqual([]);
        }
      }
    });
  }
});

for (const viewport of PHONES) {
  test(`each password rule stands on one line with the page's text at 200% at ${viewport.width}×${viewport.height}`, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'measured in mobile-chromium');
    await page.setViewportSize(viewport);
    await enlargeBeforeDrawn(page);
    for (const id of [
      'auth-page-signup--password-ready',
      'auth-page-password-reset--new-password-mismatch',
      'account-page-password-change--typed',
    ]) {
      await page.goto(`/iframe.html?id=${id}&viewMode=story`);
      const rules = page.getByRole('list', { name: passwordRuleCopy.name }).getByRole('listitem');
      await expect(rules.filter({ hasText: passwordRuleCopy.characters })).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      const broken = await rules.evaluateAll((lines) =>
        lines
          .map((line) => line.firstChild!)
          .filter((words) => {
            const range = document.createRange();
            range.selectNodeContents(words);
            return range.getClientRects().length !== 1;
          })
          .map(({ textContent }) => textContent),
      );
      expect(broken, id).toEqual([]);
    }
  });
}
