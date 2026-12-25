/** How long a skeleton stays once a reader has seen it, so it never flashes. */
const MIN_SHOWN_MS = 300;

// How much longer the skeletons on the page have to stay. A skeleton turns visible a while after it is put on the page
// (the `skeleton` utility's delay), and only its own animation knows when: the page may have been painted by the server
// long before this script ran. One not yet visible asks for nothing, so a quick answer shows no skeleton at all.
export function skeletonRest(): number {
  const now = document.timeline?.currentTime;
  if (typeof now !== 'number') return 0;
  let rest = 0;
  for (const element of document.querySelectorAll('[data-skeleton]')) {
    const animation = element.getAnimations()[0];
    if (typeof animation?.startTime !== 'number') continue;
    const shown = now - animation.startTime - (animation.effect?.getComputedTiming().delay ?? 0);
    if (shown > 0) rest = Math.max(rest, MIN_SHOWN_MS - shown);
  }
  return rest;
}

/** Draws what a read answered: at once, or when the skeleton in its place has been seen long enough. Gives the way to
 *  call that off. */
export function afterSkeleton(draw: () => void): () => void {
  const rest = skeletonRest();
  if (rest <= 0) {
    draw();
    return () => undefined;
  }
  const timer = setTimeout(draw, rest);
  return () => clearTimeout(timer);
}
