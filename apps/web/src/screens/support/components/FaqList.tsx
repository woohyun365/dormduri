'use client';

import { useEffect, useRef } from 'react';
import { Bar, Skeleton } from '@/screens/ui/feedback';
import type { FaqEntry } from '../model/supportRows';

const row = 'flex items-baseline gap-2.5 py-4 text-body lg:gap-4 lg:py-5.5';
const mark = 'w-4 shrink-0 font-bold';

// Questions that open in place (details/summary, as the Landing FAQ), without lines or boxes: the mark before a question
// takes the brand color while it is open. The question of an address (Owner OUX-Q28) starts open and is brought into view
// once, without sliding there. `onOpen` hears each question the reader opens, so the way to write can name the last one.
export function FaqList({
  items,
  openId = null,
  onOpen,
}: {
  items: readonly FaqEntry[];
  openId?: string | null;
  onOpen?: (item: FaqEntry) => void;
}) {
  const openRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    openRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [openId]);
  return (
    <div className="flex flex-col">
      {items.map((item) => (
        <details
          key={item.id}
          id={`faq-${item.id}`}
          open={item.id === openId ? true : undefined}
          ref={item.id === openId ? openRef : undefined}
          onToggle={(event) => {
            if (event.currentTarget.open) onOpen?.(item);
          }}
          className="group/faq fold scroll-mt-4"
        >
          <summary className={`${row} cursor-pointer list-none focus-visible:focus-ring`}>
            <span
              aria-hidden="true"
              className={`${mark} text-fg-subtle-large group-open/faq:text-fg-brand`}
            >
              Q
            </span>
            <span className="min-w-0 font-medium break-keep wrap-anywhere group-open/faq:font-bold">
              {item.question}
            </span>
          </summary>
          <p className="-mt-1.5 pb-5 pl-6.5 text-body-lg text-fg-muted break-keep wrap-anywhere whitespace-pre-line lg:pl-8">
            {item.answer}
          </p>
        </details>
      ))}
    </div>
  );
}

/** The questions' places while they are read. */
export function FaqSkeleton({ rows }: { rows: number }) {
  return (
    <Skeleton className="flex flex-col">
      {Array.from({ length: rows }, (_, at) => (
        <div key={at} className={row}>
          <span className={mark}>
            <Bar className="w-4" />
          </span>
          <Bar className={at % 2 ? 'w-44' : 'w-60'} />
        </div>
      ))}
    </Skeleton>
  );
}
