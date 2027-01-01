import { expect, test, type Locator, type Page } from '@playwright/test';
import { inquiriesCopy } from '@/screens/support/model/supportCopy';
import { pickCopy } from '@/screens/ui/model/pickCopy';

// Picking rows of a list to delete them (Owner 2027-01-01): where the button that deletes them stands, and that a row is
// picked wherever it is pressed.
async function openStory(page: Page, id: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}
const boxOf = async (locator: Locator) => (await locator.boundingBox())!;

const MANY = 'support-page-inquiries--picking-many';
const removeTwo = (page: Page) => page.getByRole('button', { name: pickCopy.remove(2, '건') });

// The sizes are set here, so one project measures them all.
test.skip(({ isMobile }) => isMobile);

for (const { width, height } of [
  { width: 820, height: 700 },
  { width: 1024, height: 768 },
  { width: 1440, height: 860 },
]) {
  test(`the button that deletes stays under the list, clear of the row the keyboard is on, at ${width}px`, async ({
    page,
  }) => {
    await openStory(page, MANY, width, height);
    const remove = removeTwo(page);
    // The list ends on a part of a pixel in WebKit.
    await expect(remove).toBeInViewport({ ratio: 0.99 });
    const held = await boxOf(remove);
    const boxes = page.getByRole('checkbox');
    const count = await boxes.count();
    // The list goes on under the button.
    expect((await boxOf(boxes.last())).y).toBeGreaterThan(held.y);
    for (let at = 0; at < count; at += 1) {
      await boxes.nth(at).focus();
      await expect
        .poll(async () => {
          const box = await boxOf(boxes.nth(at));
          return box.y >= 0 && box.y + box.height <= (await boxOf(remove)).y;
        })
        .toBe(true);
    }
    // Before the end of the list, where the button comes to rest under the last row.
    await boxes.first().focus();
    await expect.poll(() => boxOf(remove)).toEqual(held);
  });
}

for (const width of [1024, 1440]) {
  test(`the button that deletes ends where the pane beside the list does at ${width}px`, async ({
    page,
  }) => {
    for (const id of [MANY, 'support-page-inquiries--picking-some']) {
      await openStory(page, id, width, 768);
      const pane = page.getByText(inquiriesCopy.unchosen).locator('..');
      await expect(pane).toBeVisible();
      const bottomOf = async (locator: Locator) => {
        const box = await boxOf(locator);
        return box.y + box.height;
      };
      await expect
        .poll(async () => Math.abs((await bottomOf(removeTwo(page))) - (await bottomOf(pane))))
        .toBeLessThanOrEqual(1);
    }
  });
}

test('the button that deletes is at the end of the list in a window too short to spare the room', async ({
  page,
}) => {
  await openStory(page, MANY, 820, 480);
  await expect(removeTwo(page)).toBeVisible();
  await expect(removeTwo(page)).not.toBeInViewport();
});

test('a row is picked wherever it is pressed, and does not open', async ({ page }) => {
  await openStory(page, 'support-page-inquiries--flow', 1024, 768);
  const closed = page.getByRole('region', { name: inquiriesCopy.groups.closed });
  const rows = closed.getByRole('listitem');
  const words = (await rows.first().innerText()).split('\n')[0]!;
  await closed.getByRole('button', { name: pickCopy.start }).click();
  const row = closed.getByRole('checkbox').first();
  await expect(row).not.toBeChecked();
  const address = page.url();
  await closed.getByText(words, { exact: true }).click();
  await expect(row).toBeChecked();
  await expect(closed.getByRole('link')).toHaveCount(0);
  expect(page.url()).toBe(address);
});
