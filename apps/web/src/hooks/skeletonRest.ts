import { flushSync } from 'react-dom';

/** How long a skeleton stays once a reader has seen it, so it never flashes. */
const MIN_SHOWN_MS = 300;

// How long each skeleton on the page has been seen, longest last. A skeleton turns visible a while after it is put on the page
// (the delay of the `skeleton-bar` utility), and only its own animation knows when: the page may have been painted by the server
// long before this script ran. One not yet visible is left out.
function skeletonsSeen(): number[] {
  const now = document.timeline?.currentTime;
  if (typeof now !== 'number') return [];
  return [...document.querySelectorAll('[data-skeleton]')].flatMap((element) => {
    const animation = element.getAnimations()[0];
    if (typeof animation?.startTime !== 'number') return [];
    const seen = now - animation.startTime - (animation.effect?.getComputedTiming().delay ?? 0);
    return seen > 0 ? [seen] : [];
  });
}

/** How much longer the skeletons on the page have to stay: not at all while none is seen, so a quick answer shows none. */
export function skeletonRest(): number {
  return Math.max(0, ...skeletonsSeen().map((seen) => MIN_SHOWN_MS - seen));
}

/** Draws what a read answered: at once, or when the skeleton in its place has been seen long enough. It fades in where
 *  its place was blank (styles/tokens/utilities.css), or stands there at once in a browser that cannot fade a page. Gives
 *  the way to call that off. */
export function afterSkeleton(draw: () => void): () => void {
  let off = false;
  const drawOver = () => {
    if (!off) draw();
  };
  const fadeOver = () => {
    if (!document.startViewTransition || !document.querySelector('[data-skeleton]'))
      return drawOver();
    // The browser takes its picture of the page when this returns, so React has drawn by then. A fade that is not shown
    // (the tab is hidden, another answer came at once) is no error: the page has changed all the same.
    document.startViewTransition(() => flushSync(drawOver)).ready.catch(() => undefined);
  };
  const rest = skeletonRest();
  const timer = rest > 0 ? setTimeout(fadeOver, rest) : undefined;
  if (timer === undefined) fadeOver();
  return () => {
    off = true;
    clearTimeout(timer);
  };
}
