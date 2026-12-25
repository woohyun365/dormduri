/** How long a skeleton stays once a reader has seen it, so it never flashes. */
const MIN_SHOWN_MS = 300;

/** Long enough for React to draw the answer, and too short for another read to begin. */
const CARRY_MS = 100;

// How long each skeleton on the page has been seen, longest last. A skeleton turns visible a while after it is put on the page
// (the `skeleton` utility's delay), and only its own animation knows when: the page may have been painted by the server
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

// An answer may put other skeletons in the place of the ones a reader sees (a part that waited for it and is still read
// itself). Those would wait their own while before they show, a blink; they go on from where the ones before stood. The
// observer runs after the page is changed and before it is painted.
function carrySkeletons(): void {
  const observer = new MutationObserver(() => {
    for (const element of document.querySelectorAll('[data-skeleton]'))
      for (const animation of element.getAnimations()) animation.finish();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), CARRY_MS);
}

/** Draws what a read answered: at once, or when the skeleton in its place has been seen long enough. Gives the way to
 *  call that off. */
export function afterSkeleton(draw: () => void): () => void {
  const drawOver = () => {
    if (skeletonsSeen().length > 0) carrySkeletons();
    draw();
  };
  const rest = skeletonRest();
  if (rest <= 0) {
    drawOver();
    return () => undefined;
  }
  const timer = setTimeout(drawOver, rest);
  return () => clearTimeout(timer);
}
