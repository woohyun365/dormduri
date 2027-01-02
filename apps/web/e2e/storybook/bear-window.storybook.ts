import { expect, test, type Page } from '@playwright/test';

// The window in which a member changes their bear (screens/profile): that the nine are large enough to press and whole on
// the smallest phone and with large text, that a low screen still has the answers in sight, and the keys that choose.
const WINDOW = 'profile-component-bearwindow--default';

async function open(page: Page, width: number, height: number, text = '100%') {
  await page.setViewportSize({ width, height });
  await page.addInitScript((size) => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = size;
    });
  }, text);
  await page.goto(`/iframe.html?id=${WINDOW}&viewMode=story`);
  await expect(page.getByRole('dialog', { name: '곰두리 변경' })).toBeVisible();
}

// The sizes are set here, so one project measures them all: the phone, whose scrollbar takes no room.
test.skip(({ isMobile }) => !isMobile, 'measured in mobile-chromium');

for (const [width, height, text] of [
  [320, 568, '100%'],
  [320, 568, '200%'],
  [390, 844, '100%'],
  [1280, 800, '100%'],
  [1280, 800, '200%'],
  [844, 390, '100%'],
] as const) {
  test(`the nine faces and both answers can be reached at ${width}×${height} with the text at ${text}`, async ({
    page,
  }) => {
    await open(page, width, height, text);
    const dialog = page.getByRole('dialog');
    const faces = dialog.locator('label');
    await expect(faces).toHaveCount(9);
    for (const face of await faces.all()) {
      await face.scrollIntoViewIfNeeded();
      const box = (await face.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await face.click();
      await expect(face.getByRole('radio')).toBeChecked();
    }
    for (const name of ['취소', '변경하기']) {
      const answer = dialog.getByRole('button', { name });
      await answer.scrollIntoViewIfNeeded();
      await expect(answer).toBeInViewport({ ratio: 1 });
      const words = await answer.evaluate((button) => [button.scrollWidth, button.clientWidth]);
      expect(words[0]).toBeLessThanOrEqual(words[1]!);
    }
  });
}

test('the arrow keys choose, and the large face shows the choice', async ({ page }) => {
  await open(page, 390, 844);
  const dialog = page.getByRole('dialog');
  const shown = () => dialog.locator('form .bear-face').first().locator('img').getAttribute('src');
  await expect(dialog.getByRole('radio', { name: '헤드폰' })).toBeFocused();
  const before = await shown();
  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByRole('radio', { name: '잠옷 모자' })).toBeChecked();
  expect(await shown()).not.toBe(before);
});

test('Tab goes from the nine on to the answers', async ({ page }) => {
  await open(page, 390, 844);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio', { name: '헤드폰' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();
});
