import { expect, test, type Page } from '@playwright/test';

// The account frame's layout across the screens a signed-in member moves between (Owner 2026-12-14, PR-C4 visual
// review): the logo of the bar on top stays where it is from the arrival screen and the screen after leaving to the
// account pages at every width, the arrival screen's revision band keeps each line on one line from lg, and on a
// laptop's short screen the leave button, off in the season, is on the first screen. No class name is pinned.
async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const BAR_STORIES = [
  'account-page-arrival--revision-notice',
  'account-page-delete--done',
  'account-page-password-change--dark',
  'account-page-delete--dark',
];

for (const viewport of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`the bar's logo stands at one place on the account screens at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const lefts: Record<string, number> = {};
    for (const id of BAR_STORIES) {
      await openStory(page, id);
      const box = await page
        .locator('#storybook-root header')
        .getByRole('link')
        .first()
        .boundingBox();
      expect(box, id).not.toBeNull();
      lefts[id] = Math.round(box!.x);
    }
    const accountPage = lefts['account-page-password-change--dark'];
    for (const id of BAR_STORIES)
      expect(lefts[id], `${id} at ${viewport.width}px`).toBe(accountPage);
  });
}

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`each revision band line fits on one line at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'account-page-arrival--revision-notice');
    const lines = page.getByRole('complementary', { name: '개정 예고' }).locator('p');
    await expect(lines).not.toHaveCount(0);
    const tops = await lines.evaluateAll((elements) =>
      elements.map((line) => ({
        words: Math.round(line.querySelector('span')!.getBoundingClientRect().top),
        link: Math.round(line.querySelector('a')!.getBoundingClientRect().top),
        height: Math.round(line.getBoundingClientRect().height),
        lineHeight: Number.parseFloat(getComputedStyle(line).lineHeight),
      })),
    );
    for (const [index, line] of tops.entries()) {
      expect(
        Math.abs(line.link - line.words),
        `line ${index + 1}: link beside the words`,
      ).toBeLessThanOrEqual(4);
      expect(line.height, `line ${index + 1}: one line`).toBeLessThanOrEqual(
        Math.ceil(line.lineHeight) + 1,
      );
    }
  });
}

for (const viewport of [
  { width: 1024, height: 768 },
  { width: 1366, height: 768 },
]) {
  test(`the leave button, off in the season, is on the first screen at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openStory(page, 'account-page-delete--season-blocked');
    const button = page.getByRole('button', { name: '탈퇴하기' });
    await expect(button).toBeDisabled();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  });
}
