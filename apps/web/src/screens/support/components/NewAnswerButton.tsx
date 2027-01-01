'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { barRoom } from '@/screens/ui/frame/barRoom';
import { scrollsInside } from '@/screens/ui/talk';
import { inquiryDetailCopy } from '../model/supportCopy';

type Place = 'above' | 'below' | 'seen';

const onResize = (look: () => void) => {
  window.addEventListener('resize', look);
  return () => window.removeEventListener('resize', look);
};

// The way to the first answer that came while its place was off the screen, at the edge it lies beyond. An answer that has
// been on the screen once needs none again. It floats over the messages on a face of its own, as the notice that something
// is done does: the grey of a button on the page would sink into what passes under it (Owner 2026-12-29).
export function NewAnswerButton({
  answerIds,
  items,
  talkRef,
}: {
  /** The answers that came while the page is open, in their order. */
  answerIds: readonly string[];
  /** The messages on the page by their id. */
  items: RefObject<ReadonlyMap<string, HTMLLIElement>>;
  /** The part that scrolls, when the page holds its frame: its edges are then the screen's (TalkFrame). */
  talkRef: RefObject<HTMLElement | null>;
}) {
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(new Map());
  const inside = useSyncExternalStore(
    onResize,
    () => scrollsInside(talkRef.current),
    () => false,
  );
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
      inside
        ? { root: talkRef.current, rootMargin: '-48px 0px' }
        : { rootMargin: `${-48 - bar}px 0px -48px` },
    );
    for (const id of answerIds) {
      const item = items.current.get(id);
      if (!item) continue;
      ids.set(item, id);
      observer.observe(item);
    }
    return () => observer.disconnect();
  }, [answerIds, items, talkRef, inside, bar]);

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
      className={`${inside ? 'absolute' : 'fixed'} left-1/2 z-40 inline-flex min-h-target-primary -translate-x-1/2 items-center justify-center gap-2 rounded-full border border-transparent bg-layer-floating px-4.5 text-body-sm font-semibold depth-notice focus-visible:focus-ring ${!above ? 'bottom-4' : inside ? 'top-4' : 'top-4 bar-stays:top-18'}`}
    >
      <Arrow aria-hidden="true" className="size-4 shrink-0" />
      {inquiryDetailCopy.showAnswer}
    </button>
  );
}
