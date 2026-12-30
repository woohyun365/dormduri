import { expect, test, type Page } from '@playwright/test';
import { profileCopy } from '@/screens/settings/model/settingsCopy';
import { lockedRowCopy } from '@/screens/ui/model/lockedRow';

// The bubble of a locked row (Owner 2026-12-29): it stands at the lock, under the row where the screen has room and over it
// where not, and never leaves the screen.
const LOCKED = '/iframe.html?id=settings-page-profile--after-registration&viewMode=story';

const row = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`${name}.*${lockedRowCopy.locked}`) });

async function openRow(page: Page, name: string) {
  await row(page, name).click();
  await expect(row(page, name)).toHaveAttribute('aria-expanded', 'true');
  const id = (await row(page, name).getAttribute('aria-controls'))!;
  return page.locator(`[id="${id}"]`);
}

for (const width of [320, 390, 834, 1280]) {
  test(`the bubble stays on the screen beside its lock at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(LOCKED);
    const before = (await row(page, profileCopy.rows.college).boundingBox())!;
    const bubble = await openRow(page, profileCopy.rows.college);
    await expect(bubble).toContainText(profileCopy.locks.collegeUsed);
    const box = (await bubble.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThan(before.y + before.height / 2);
    expect(box.y).toBeLessThanOrEqual(before.y + before.height);
    // It lies over the rows and moves none of them.
    expect(await row(page, profileCopy.rows.college).boundingBox()).toEqual(before);
    const ask = (await bubble.getByRole('link', { name: lockedRowCopy.ask }).boundingBox())!;
    expect(ask.height).toBeGreaterThanOrEqual(44);
  });
}

test('the bubble opens over its row when the screen ends under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(LOCKED);
  const last = row(page, profileCopy.rows.birthYear);
  const { y, height } = (await last.boundingBox())!;
  await page.setViewportSize({ width: 390, height: Math.ceil(y + height + 20) });
  const bubble = await openRow(page, profileCopy.rows.birthYear);
  const place = (await last.boundingBox())!;
  const box = (await bubble.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThan(place.y + place.height / 2);
});
