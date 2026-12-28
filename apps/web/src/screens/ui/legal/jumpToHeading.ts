import type { MouseEvent } from 'react';

export function decodeHash(hash: string): string {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
}

// A table-of-contents link moves to its heading without adding a history entry (Owner 2026-11-16): on a page of its own
// the address shows the article, so a copied address opens there, while the browser's back button and '이전 화면으로' go to
// the previous page instead of the previous article. In a window over another page (`keepAddress`) the address is that
// page's and stays. The heading takes focus so the next Tab continues in the article. A modified click (new tab, new
// window) is left to the browser.
export function jumpToHeading(
  event: MouseEvent<HTMLAnchorElement>,
  id: string,
  { keepAddress = false }: { keepAddress?: boolean } = {},
): void {
  const modified =
    event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  // The address of a window's heading is no page to open: there the link always moves in place.
  if (modified && !keepAddress) return;
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  if (!keepAddress) {
    window.history.replaceState(window.history.state, '', `#${encodeURIComponent(id)}`);
  }
  // `auto` follows the page's scroll-behavior: smooth, or instant under reduced motion.
  target.scrollIntoView({ block: 'start' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}
