'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { inquiryDetailCopy } from '../model/supportCopy';

// The way to an answer that came while its place was off the screen, at the edge it lies beyond. It goes away for good
// once the answer has been on the screen.
export function NewAnswerButton({ answerRef }: { answerRef: RefObject<HTMLLIElement | null> }) {
  const [place, setPlace] = useState<'above' | 'below' | null>(null);
  useEffect(() => {
    const answer = answerRef.current;
    if (!answer) return;
    // A sliver at the edge is not yet an answer on the screen.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) observer.disconnect();
        setPlace(
          entry.isIntersecting ? null : entry.boundingClientRect.top < 0 ? 'above' : 'below',
        );
      },
      { rootMargin: '-48px 0px' },
    );
    observer.observe(answer);
    return () => observer.disconnect();
  }, [answerRef]);
  if (!place) return null;
  const Arrow = place === 'above' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => {
        answerRef.current?.scrollIntoView({ block: 'start' });
        answerRef.current?.focus({ preventScroll: true });
      }}
      className={`${secondaryButton} fixed left-1/2 z-40 -translate-x-1/2 rounded-full ${place === 'above' ? 'top-4' : 'bottom-4'}`}
    >
      <Arrow aria-hidden="true" className="size-4 shrink-0" />
      {inquiryDetailCopy.showAnswer}
    </button>
  );
}
