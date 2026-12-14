import { expect, test, type Page } from '@playwright/test';
import { deleteCopy } from '@/screens/account/model/deleteCopy';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';

// The account frame's layout across the screens a signed-in member moves between (Owner 2026-12-14 visual
// review): the logo of the bar on top stays where it is from the arrival screen and the screen after leaving to the
// account pages at every width, the arrival screen's revision band keeps each line on one line from lg, and on a
// laptop's short screen the leave button, off in the season, is on the first screen. No class name or markup inside a
// line is pinned: a line is a paragraph of the band, and one line tall holds its words and its link together.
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
    const lines = page
      .getByRole('complementary', { name: revisionNoticeCopy.regionLabel })
      .getByRole('paragraph');
    await expect(lines).not.toHaveCount(0);
    for (const [index, line] of (await lines.all()).entries()) {
      await expect(line.getByRole('link'), `line ${index + 1}: its link`).toHaveCount(1);
      const { height, lineHeight } = await line.evaluate((element) => ({
        height: Math.round(element.getBoundingClientRect().height),
        lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      }));
      expect(height, `line ${index + 1}: one line`).toBeLessThanOrEqual(Math.ceil(lineHeight) + 1);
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
    const button = page.getByRole('button', { name: deleteCopy.submit });
    await expect(button).toBeDisabled();
    const box = await button.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
  });
}
