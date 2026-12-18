import { expect, test, type Page } from '@playwright/test';
import { signupConsentCopy } from '@/screens/auth/model/signupCopy';

// The window a legal document is read in, over the signup's consent step and the reconsent screen (Owner 2026-12-18):
// a long document does not make the window taller than its part of the screen, only its text scrolls, so the title, the
// date and the close button stay in view to the end, and the keyboard reaches the text. Measured in a browser because
// jsdom has no layout. The axe check of these stories is stories.storybook.ts's.
const STORIES = [
  'auth-page-signup--consent-document',
  'auth-page-signup--consent-document-light',
  'auth-page-reconsent--read-document',
  'auth-page-reconsent--read-document-light',
];

// The most of the screen's height the window takes: a sheet under md, a window in the middle from md.
const VIEWPORTS = [
  { width: 390, height: 844, most: 0.9 },
  { width: 844, height: 390, most: 0.85 },
  { width: 768, height: 1024, most: 0.85 },
  { width: 1280, height: 800, most: 0.85 },
];

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
}

async function expectOnlyTheTextToScroll(page: Page, most: number) {
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const title = dialog.getByRole('heading', { level: 2 });
  const close = dialog.getByRole('button');
  const text = dialog.getByRole('region', { name: (await title.textContent()) ?? '' });
  await expect(close).toBeFocused();

  const window = await dialog.locator('> *').boundingBox();
  expect(window!.height).toBeLessThanOrEqual(page.viewportSize()!.height * most + 1);
  const before = await title.boundingBox();

  await page.keyboard.press('Tab');
  await expect(text).toBeFocused();
  // The document is longer than the window, or the checks below say nothing.
  expect(
    await text.evaluate((element) => element.scrollHeight - element.clientHeight),
  ).toBeGreaterThan(0);
  await page.keyboard.press('End');
  await expect(text.locator('> *').last()).toBeInViewport();
  await expect
    .poll(() =>
      text.evaluate(
        (element) => element.scrollHeight - element.clientHeight - Math.round(element.scrollTop),
      ),
    )
    .toBeLessThanOrEqual(1);

  expect(await title.boundingBox()).toEqual(before);
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(close).toBeInViewport({ ratio: 1 });
  expect(await dialog.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
  expect(await text.evaluate((element) => getComputedStyle(element).overscrollBehaviorY)).toBe(
    'contain',
  );
}

for (const { most, ...viewport } of VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`;

  for (const id of STORIES) {
    test(`${id} scrolls the document's text only at ${size}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openStory(page, id);
      await expectOnlyTheTextToScroll(page, most);
    });
  }

  // Its caption is drawn for screen readers only and placed absolutely: it must not lengthen the window.
  test(`a document with a table scrolls its text only at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'auth-page-signup--consent');
    await page
      .getByRole('button', { name: `${signupConsentCopy.view} (${signupConsentCopy.collection})` })
      .click();
    await expect(page.getByRole('dialog').getByRole('table').first()).toBeAttached();
    await expectOnlyTheTextToScroll(page, most);
  });
}
