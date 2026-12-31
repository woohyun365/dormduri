import { expect, test, type Page } from '@playwright/test';

// The exception screens paint the outside of the page with CSS alone (src/screens/ui/frame/pageBackdrop.ts): their
// root's ::before is a fixed layer of the root's own background reaching one screen past the screen on every side.
// How a browser paints an overscroll or the strip its bars uncover cannot be driven from here, so this checks the
// layer itself in both palettes. A fixed layer's insets are lengths of its containing block, the layout viewport,
// which leaves out a classic scrollbar's gutter (Linux Chromium reserves 15px of it under the app's stable scrollbar
// gutter even when nothing scrolls, while window.innerWidth and the root element's clientWidth there still count it).
// So the screen is measured as a hidden fixed probe with zero insets in the body, whose containing block is the layout
// viewport itself and not any wrapper around the root. No class name is pinned.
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
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none';
        document.body.append(probe);
        const viewport = probe.getBoundingClientRect();
        probe.remove();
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
          width: viewport.width,
          height: viewport.height,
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

// The picture, title and button stand a little above the middle: from md the room left under the bar is shared 2 above
// to 3 below, on a phone they start at the top, and a low window keeps the 36px above and scrolls. The static pages
// nginx serves share these numbers (infra/user-host/ingress/html).
const TOP = 36;
for (const [what, width, height] of [
  ['PC', 1440, 900],
  ['큰 PC', 1920, 1080],
  ['태블릿', 834, 1112],
  ['낮은 창', 1280, 600],
  ['휴대전화', 390, 844],
] as const) {
  test(`${what}에서 예외 화면의 그림과 글이 정한 높이에 선다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const id of STORIES.filter((story) => story.endsWith('--light'))) {
      await openStory(page, id);
      const room = await page.locator('main:has(h1)').evaluate((main) => {
        const box = main.getBoundingClientRect();
        const parts = [...main.querySelectorAll('*')]
          .map((part) => part.getBoundingClientRect())
          .filter((part) => part.height > 1);
        return {
          above: Math.min(...parts.map((part) => part.top)) - box.top,
          below: box.bottom - Math.max(...parts.map((part) => part.bottom)),
          scrolls: document.documentElement.scrollHeight > window.innerHeight,
        };
      });
      if (width < 768 || room.scrolls) expect(room.above, id).toBeCloseTo(TOP, 0);
      else {
        expect(room.above, id).toBeGreaterThan(TOP);
        expect((room.above - TOP) / (room.below - TOP), id).toBeCloseTo(2 / 3, 1);
      }
      expect(room.scrolls, id).toBe(what === '낮은 창');
    }
  });
}
