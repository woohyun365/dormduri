import { expect, test, type Page } from '@playwright/test';

// The exception screens paint the outside of the page with CSS alone (src/screens/ui/frame/pageBackdrop.ts): their
// root's ::before is a fixed layer of the root's own background reaching one screen past the screen on every side.
// How a browser paints an overscroll or the strip its bars uncover cannot be driven from here, so this checks the
// layer itself in both palettes. A fixed layer's insets are lengths of the layout viewport, which leaves out a classic
// scrollbar (Linux Chromium keeps 15px of it with the app's stable scrollbar gutter), so the screen is measured as
// the root element's client box and not as window.innerWidth. No class name is pinned.
const STORIES = [
  'exception-page-not-found--dark',
  'exception-page-not-found--light',
  'exception-page-route-error--dark',
  'exception-page-route-error--light',
  'exception-page-service-error--dark',
  'exception-page-service-error--light',
];

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

for (const id of STORIES) {
  test(`${id} lays the root's background past the screen on every side`, async ({ page }) => {
    await openStory(page, id);
    const layer = await page
      .locator('#storybook-root [data-palette]')
      .first()
      .evaluate((root) => {
        const before = getComputedStyle(root, '::before');
        return {
          content: before.content,
          position: before.position,
          pointerEvents: before.pointerEvents,
          zIndex: Number(before.zIndex),
          color: before.backgroundColor,
          rootColor: getComputedStyle(root).backgroundColor,
          top: Number.parseFloat(before.top),
          right: Number.parseFloat(before.right),
          bottom: Number.parseFloat(before.bottom),
          left: Number.parseFloat(before.left),
          width: document.documentElement.clientWidth,
          height: document.documentElement.clientHeight,
        };
      });

    expect(layer.content).not.toBe('none');
    expect(layer.position).toBe('fixed');
    expect(layer.pointerEvents).toBe('none');
    expect(layer.zIndex).toBeLessThan(0);
    expect(layer.color).toBe(layer.rootColor);
    expect(layer.top).toBeLessThanOrEqual(-layer.height);
    expect(layer.bottom).toBeLessThanOrEqual(-layer.height);
    expect(layer.left).toBeLessThanOrEqual(-layer.width);
    expect(layer.right).toBeLessThanOrEqual(-layer.width);
  });
}
