import { expect, test, type Page } from '@playwright/test';
import { longInquiry, resolvedInquiry } from '@/screens/support/__stories__/fixtures';
import { inquiryDetailCopy } from '@/screens/support/model/supportCopy';
import type { InquiryDetail } from '@/screens/support/model/supportRows';

// The messages after an inquiry's text stand like a chat at every width (Owner 2026-12-26 PC9-Q49): the operators' on the
// left, the member's on the right, none across the whole width, and a long one stays in its bubble. In the forced colors of
// a high contrast mode, which drop the bubbles' fills, each keeps an edge.
const STORIES: readonly (readonly [id: string, inquiry: InquiryDetail])[] = [
  ['support-page-inquirydetail--resolved', resolvedInquiry],
  ['support-page-inquirydetail--long-messages', longInquiry],
];

async function openStory(page: Page, id: string) {
  await page.goto(`/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`);
  await expect(page.locator('body')).toHaveClass(/sb-show-main/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

const bubble = (page: Page, body: string) =>
  page.getByRole('listitem').getByText(body.split('\n')[0]!);

for (const width of [320, 390, 1280]) {
  for (const [id, { messages }] of STORIES) {
    test(`${id}: each side keeps its place at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openStory(page, id);
      const thread = (await page
        .getByRole('list')
        .filter({ has: bubble(page, messages[1]!.body) })
        .boundingBox())!;
      for (const { sender, body } of messages.slice(1)) {
        const box = (await bubble(page, body).boundingBox())!;
        const left = Math.round(box.x - thread.x);
        const right = Math.round(thread.x + thread.width - box.x - box.width);
        if (sender === 'USER') {
          expect(right, body).toBe(0);
          expect(left, body).toBeGreaterThan(thread.width * 0.1);
        } else {
          expect(left, body).toBe(0);
          expect(right, body).toBeGreaterThan(thread.width * 0.1);
        }
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  }
}

test('each message keeps an edge in forced colors', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await openStory(page, 'support-page-inquirydetail--resolved');
  for (const { body } of resolvedInquiry.messages.slice(1)) {
    const edge = await bubble(page, body).evaluate((element) => {
      const { borderTopWidth, borderTopColor } = getComputedStyle(element);
      return { width: borderTopWidth, color: borderTopColor };
    });
    expect(edge.width, body).toBe('1px');
    expect(edge.color, body).not.toMatch(/^rgba\(.*, 0\)$/);
  }
});

// The box for a follow-up (Owner 2026-12-26 PC9-Q50, PC9-Q51): on a phone it starts at one line with the send button
// beside it, grows with what is written and scrolls inside from about seven lines; from sm it stays the large box with the
// button under it. One box and one button serve both, so turning the phone keeps the words and the focus.
const OPEN = 'support-page-inquirydetail--resolved';

async function composer(page: Page) {
  const box = page.getByRole('textbox', { name: inquiryDetailCopy.reply });
  const send = page.getByRole('button', { name: inquiryDetailCopy.replySend, exact: true });
  // Read at once: the page may scroll to the words being written.
  const places = async () =>
    box.evaluate(
      (area, button) => ({
        box: area.getBoundingClientRect().toJSON() as DOMRect,
        send: button!.getBoundingClientRect().toJSON() as DOMRect,
      }),
      await send.elementHandle(),
    );
  return { box, send, places };
}

for (const width of [320, 390]) {
  test(`the follow-up box grows from one line beside its button at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await openStory(page, OPEN);
    const { box, send, places } = await composer(page);
    const bottom = ({ y, height }: { y: number; height: number }) => Math.round(y + height);

    const empty = await places();
    expect(empty.box.height).toBeLessThanOrEqual(48);
    expect([empty.send.width, empty.send.height]).toEqual([44, 44]);
    expect(empty.send.x).toBeGreaterThanOrEqual(empty.box.x + empty.box.width);

    await box.pressSequentially('첫 줄');
    await box.press('Enter');
    await box.pressSequentially('둘째 줄');
    await expect(box).toHaveValue('첫 줄\n둘째 줄');
    const two = await places();
    expect(two.box.height).toBeGreaterThan(empty.box.height);
    expect(bottom(two.send)).toBe(bottom(two.box));

    await box.fill(Array.from({ length: 20 }, (_, index) => `${index + 1}번째 줄`).join('\n'));
    const long = await places();
    expect(long.box.height).toBeLessThanOrEqual(200);
    expect(bottom(long.send)).toBe(bottom(long.box));
    expect(await box.evaluate((area) => area.scrollHeight > area.clientHeight)).toBe(true);

    await box.fill('');
    await send.click();
    await expect(box).toHaveAccessibleDescription(inquiryDetailCopy.replyMissing);
    await expect(box).toBeFocused();
    const missing = await page
      .getByText(inquiryDetailCopy.replyMissing)
      .evaluate((words) => words.getBoundingClientRect().top);
    expect(missing).toBeGreaterThanOrEqual(bottom((await places()).box));
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });
}

test('the follow-up box stays large on a laptop, and turning a phone keeps the words and the focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openStory(page, OPEN);
  const { box, places } = await composer(page);
  await box.fill('쓰던 글');
  await expect(box).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(box).toHaveValue('쓰던 글');
  await expect(box).toBeFocused();
  const { box: area, send } = await places();
  expect(area.height).toBeGreaterThanOrEqual(144);
  expect(send.y).toBeGreaterThanOrEqual(area.y + area.height);
  expect(Math.round(send.x + send.width)).toBe(Math.round(area.x + area.width));
});
