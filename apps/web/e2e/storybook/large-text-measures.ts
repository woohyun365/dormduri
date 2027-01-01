import type { Locator, Page } from '@playwright/test';
import { builtStories, type StoryEntry } from './built-stories';

const isPage = ({ type, title, importPath }: StoryEntry) =>
  type === 'story' && importPath.startsWith('./src/screens/') && title.split('/')[1] === 'Page';
// A story of the same state in another palette has the same words at the same places.
const state = ({ id }: StoryEntry) => id.replace(/-(?:dark|light|auto)$/u, '');

/** Every page of the service by its name, with one story of each state: a new page is measured without a line in a test. */
export const pageStories = Map.groupBy(
  Map.groupBy(builtStories().filter(isPage), state)
    .values()
    .map(([first]) => first!),
  ({ title }) => title,
);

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

/**
 * What a reader of the page cannot get to without scrolling the whole screen to the side: how far the page or the window over
 * it goes past the screen, and the words and icons past either side of it or of a part that cuts them off. Words in a wide
 * table, which scrolls to the side by itself, or that end in an ellipsis where they have to, are left out.
 */
export const pastScreen = (page: Page) =>
  page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    for (const layer of [
      document.documentElement,
      ...document.querySelectorAll<HTMLElement>('dialog[open]'),
    ]) {
      const over = layer.scrollWidth - layer.clientWidth;
      if (over > 0) found.push(`${layer.tagName.toLowerCase()} is ${over}px too wide`);
    }
    const leftOut = (holder: Element) => {
      for (let box: Element | null = holder; box; box = box.parentElement) {
        if (box === document.body || box.tagName === 'DIALOG') return false;
        // Said to a screen reader only, on this width or on all.
        if (box instanceof HTMLElement && box.offsetWidth <= 1) return true;
        if (getComputedStyle(box).textOverflow === 'ellipsis') return true;
        // A part that scrolls down has the same computed overflow, so the table says which one it is.
        if (box.querySelector(':scope > table') && box.scrollWidth > box.clientWidth) return true;
      }
      return false;
    };
    const shown = (holder: Element) =>
      holder.checkVisibility({ opacityProperty: true }) &&
      // A picture of a screen, drawn to scale, is read by its name.
      !holder.closest('[role="img"]') &&
      !leftOut(holder);
    /** Where what stands in a box is drawn no further: the screen, or a part that hides what goes past it. */
    const sides = (holder: Element) => {
      let [left, right] = [0, width];
      for (
        let box: Element | null = holder;
        box && box !== document.body;
        box = box.parentElement
      ) {
        if (getComputedStyle(box).overflowX === 'visible') continue;
        const edge = box.getBoundingClientRect();
        [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
      }
      return { left: left - 0.5, right: right + 0.5 };
    };
    const words = document.createTreeWalker(
      document.querySelector('#storybook-root')!,
      NodeFilter.SHOW_TEXT,
    );
    while (words.nextNode()) {
      const text = words.currentNode as Text;
      const holder = text.parentElement!;
      if (!text.data.trim() || !shown(holder)) continue;
      const { left, right } = sides(holder);
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const line of range.getClientRects()) {
        if (line.width >= 1 && (line.right > right || line.left < left)) found.push(text.data);
      }
    }
    for (const icon of document.querySelectorAll('#storybook-root svg')) {
      if (!shown(icon)) continue;
      const box = icon.getBoundingClientRect();
      const { left, right } = sides(icon.parentElement!);
      if (box.right > right || box.left < left) {
        found.push(
          `icon ${icon.getAttribute('class') ?? ''} by ${icon.parentElement!.textContent}`,
        );
      }
    }
    return found;
  });

/** The words of a title that are divided between two lines. */
export const brokenWords = (title: Locator) =>
  title.evaluate((heading) => {
    const found: string[] = [];
    const words = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      for (const { 0: word, index } of (words.currentNode as Text).data.matchAll(/\S+/gu)) {
        const range = document.createRange();
        range.setStart(words.currentNode, index);
        range.setEnd(words.currentNode, index + word.length);
        if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) {
          found.push(word);
        }
      }
    }
    return found;
  });
