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
  });
}
