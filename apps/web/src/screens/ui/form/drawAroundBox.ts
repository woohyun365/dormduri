import { flushSync } from 'react-dom';

/**
 * Draws a change of the page. A box being written in stays where it is on the screen, with what came above it pushed up:
 * no browser does that by itself, and on a phone the box would go under the keyboard.
 */
export function drawAroundBox(draw: () => void) {
  const box = document.activeElement;
  if (!(box instanceof HTMLTextAreaElement)) return draw();
  const { top } = box.getBoundingClientRect();
  flushSync(draw);
  if (!box.isConnected) return;
  window.scrollBy({ top: box.getBoundingClientRect().top - top, behavior: 'instant' });
}
