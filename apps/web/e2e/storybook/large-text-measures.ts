import type { Page } from '@playwright/test';

/** The words and icons drawn past the right side, where the frame clips them, and the words drawn over others. */
export const lostWords = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const root = document.querySelector('#storybook-root')!;
    const cut: string[] = [];
    const drawn: { text: string; line: DOMRect }[] = [];
    const words = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const text = words.currentNode as Text;
      const holder = text.parentElement!;
      if (!text.data.trim() || !holder.checkVisibility() || holder.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (line.right > width + 0.5) cut.push(text.data);
        // Lines of a tight title touch, so only a deep overlap is one.
        const over = drawn.find(
          ({ line: other }) =>
            Math.min(line.right, other.right) - Math.max(line.left, other.left) > 2 &&
            Math.min(line.bottom, other.bottom) - Math.max(line.top, other.top) > line.height / 3,
        );
        if (over) cut.push(`${text.data} over ${over.text}`);
        drawn.push({ text: text.data, line });
      }
    }
    for (const icon of root.querySelectorAll('svg')) {
      if (icon.checkVisibility() && icon.getBoundingClientRect().right > width + 0.5) {
        cut.push(icon.getAttribute('class') ?? 'svg');
      }
    }
    return cut;
  });

/** How far the page goes past the right side of the screen. */
export const pageOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

/** Which of a one-digit and the longest count stay within the badge of the bar's bell. */
export const badgeFit = (page: Page) =>
  page.locator('header.service-bar span[aria-hidden].bg-brand-solid:visible').evaluate((badge) =>
    ['3', '9+'].filter((count) => {
      badge.textContent = count;
      const words = document.createRange();
      words.selectNodeContents(badge);
      // The digits are about 0.72 of the font size high, so a number up to 0.8 of the badge keeps a rim around it.
      return (
        parseFloat(getComputedStyle(badge).fontSize) <= badge.clientHeight * 0.8 &&
        words.getBoundingClientRect().width < badge.clientWidth
      );
    }),
  );
