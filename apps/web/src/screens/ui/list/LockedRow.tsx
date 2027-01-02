'use client';

import { ChevronRight, Lock } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useEffectEvent, useId, useRef, useState, type FocusEvent } from 'react';
import { lockedRowCopy, type RowLock } from '../model/lockedRow';
import { servicePaths } from '../model/servicePaths';
import { barRoom } from '../frame/barRoom';
import { serviceRoute } from '../nav/serviceRoute';
import { heightOf, Parts, row, type PlainRowParts } from './PlainRows';

/** Puts the bubble over its row where the screen has no room for it under the row and has it above, under the page's bar. */
function placeBubble(bubble: HTMLDivElement | null) {
  if (!bubble) return;
  const { top, bottom, height } = bubble.getBoundingClientRect();
  const rowTop = bubble.closest('li')?.getBoundingClientRect().top ?? top;
  if (bottom > window.innerHeight && rowTop - barRoom() > height) bubble.dataset.above = '';
}

// A row whose value cannot change now (Owner 2026-12-29): as high as the rows that open a page, with a lock in the place
// of their arrow. The whole row is one button that opens the reason in a bubble at the lock; a pointer over it opens
// nothing. Another press, a press outside, Esc and moving the focus on close it, so only one is open.
export function LockedRow({ lock, ...parts }: PlainRowParts & { lock: RowLock }) {
  const bubbleId = useId();
  const item = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    setOpen(false);
    button.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    const onPress = (event: PointerEvent) => {
      if (event.target instanceof Node && !item.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  function onBlur(event: FocusEvent<HTMLLIElement>) {
    // Without a next element the focus left the document (another tab or app).
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }

  return (
    <li ref={item} onBlur={onBlur} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? bubbleId : undefined}
        onClick={() => setOpen(!open)}
        className={`${row} ${heightOf(parts)} rounded-control focus-visible:focus-ring`}
      >
        <Parts {...parts} />
        <span className="flex size-5 shrink-0 items-center justify-center">
          <Lock
            aria-hidden="true"
            className={`size-4.5 ${open ? 'text-fg-brand' : parts.size === 'panel' ? 'text-fg-quiet' : 'text-fg-subtle-large'}`}
          />
          <span className="sr-only">{lockedRowCopy.locked}</span>
        </span>
      </button>
      {/* On the page before its words, so a screen reader hears them as the bubble opens. */}
      <div aria-live="polite">
        {open ? (
          <div
            ref={placeBubble}
            id={bubbleId}
            className="group absolute top-full -right-1 z-20 -mt-2 w-74 max-w-full rounded-sheet border border-stroke-subtle bg-layer-bubble px-4.5 pt-3.5 pb-2 text-body-sm font-medium depth-bubble data-above:top-auto data-above:bottom-full data-above:mt-0 data-above:-mb-2 md:w-80"
          >
            <span
              aria-hidden="true"
              className="absolute -top-1.75 right-1.5 size-3.5 rotate-45 border-t border-l border-stroke-subtle bg-layer-bubble group-data-above:top-auto group-data-above:-bottom-1.75 group-data-above:border-0 group-data-above:border-r group-data-above:border-b"
            />
            <p className="relative pb-1.5">{lock.reason}</p>
            {lock.ask ? (
              <Link
                href={serviceRoute(servicePaths.newInquiry)}
                className="relative -mt-2.75 inline-flex min-h-target-primary items-center gap-0.5 rounded-control font-bold text-fg-brand focus-visible:focus-ring"
              >
                {lockedRowCopy.ask}
                <ChevronRight aria-hidden="true" className="size-4" />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
