import { expect, test, type Page } from '@playwright/test';
import { longInquiry, resolvedInquiry } from '@/screens/support/__stories__/fixtures';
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
