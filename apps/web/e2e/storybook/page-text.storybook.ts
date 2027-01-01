import { expect, test, type Page } from '@playwright/test';
import { badgeFit, lostWords, pageOverflow } from './large-text-measures';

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
