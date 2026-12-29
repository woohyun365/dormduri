'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { inquiryDetailCopy } from '../model/supportCopy';

type Place = 'above' | 'below' | 'seen';

const onResize = (look: () => void) => {
  window.addEventListener('resize', look);
  return () => window.removeEventListener('resize', look);
};
// What lies under the service's bar is not on the screen (the room of `service-bar`, styles/tokens/utilities.css). A low
// screen, as of a phone that is turned, has none.
const barRoom = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;

// The way to the first answer that came while its place was off the screen, at the edge it lies beyond. An answer that has
// been on the screen once needs none again.
export function NewAnswerButton({
  answerIds,
  items,
}: {
  /** The answers that came while the page is open, in their order. */
  answerIds: readonly string[];
  /** The messages on the page by their id. */
  items: RefObject<ReadonlyMap<string, HTMLLIElement>>;
}) {
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map());
  const bar = useSyncExternalStore(onResize, barRoom, () => 0);
  useEffect(() => {
    const ids = new Map<Element, string>();
    // A sliver at the edge is not yet an answer on the screen.
    const observer = new IntersectionObserver(
      (entries) =>
        setPlaces((last) => {
          const next = new Map(last);
          for (const { target, isIntersecting, boundingClientRect, rootBounds } of entries) {
            const id = ids.get(target);
            if (id === undefined || next.get(id) === 'seen') continue;
            const above = boundingClientRect.top < (rootBounds?.top ?? 0);
            next.set(id, isIntersecting ? 'seen' : above ? 'above' : 'below');
          }
          return next;
        }),
      { rootMargin: `${-48 - bar}px 0px -48px` },
    );
    for (const id of answerIds) {
      const item = items.current.get(id);
      if (!item) continue;
      ids.set(item, id);
      observer.observe(item);
    }
    return () => observer.disconnect();
  }, [answerIds, items, bar]);

  const answerId = answerIds.find((id) => (places.get(id) ?? 'seen') !== 'seen');
  if (answerId === undefined) return null;
  const above = places.get(answerId) === 'above';
  const Arrow = above ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => {
        const answer = items.current.get(answerId);
        answer?.scrollIntoView({ block: 'start' });
        answer?.focus({ preventScroll: true });
      }}
      className={`${secondaryButton} fixed left-1/2 z-40 -translate-x-1/2 rounded-full ${above ? 'top-4 bar-stays:top-18' : 'bottom-4'}`}
    >
      <Arrow aria-hidden="true" className="size-4 shrink-0" />
      {inquiryDetailCopy.showAnswer}
    </button>
  );
}
