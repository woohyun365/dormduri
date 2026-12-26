'use client';

import { useEffect, useRef } from 'react';
import { Bar, Skeleton } from '@/screens/ui/feedback';
import { supportCategoryLabels } from '../model/supportCopy';
import type { FaqEntry } from '../model/supportRows';

const panel = 'flex flex-col rounded-panel border border-stroke-subtle bg-layer-default px-4';

// Questions that open in place (details/summary, as the Landing FAQ), each with its kind above the question. The
// question of an address (Owner OUX-Q28) starts open and is brought into view once. `onOpen` hears each question the
// reader opens, so the way to write can name the last one.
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
    openRef.current?.scrollIntoView({ block: 'start' });
  }, [openId]);
  return (
    <div className={panel}>
      {items.map((item) => (
        <details
          key={item.id}
          id={`faq-${item.id}`}
          open={item.id === openId ? true : undefined}
          ref={item.id === openId ? openRef : undefined}
          onToggle={(event) => {
            if (event.currentTarget.open) onOpen?.(item);
          }}
          className="group/faq fold scroll-mt-4 border-b border-stroke-subtle last:border-b-0"
        >
          <summary className="flex min-h-target-primary cursor-pointer list-none items-center justify-between gap-4 py-3 focus-visible:focus-ring">
            <span className="flex flex-col gap-0.5">
              <span className="text-label text-fg-muted">
                {supportCategoryLabels[item.category]}
              </span>
              <span className="text-body-sm font-medium">{item.question}</span>
            </span>
            <span aria-hidden="true" className="fold-mark text-title-3 group-open/faq:rotate-45">
              +
            </span>
          </summary>
          <p className="pb-4 text-body-sm whitespace-pre-line text-fg-muted">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

/** The questions' places while they are read. */
export function FaqSkeleton({ rows }: { rows: number }) {
  return (
    <Skeleton className={panel}>
      {Array.from({ length: rows }, (_, at) => (
        <div
          key={at}
          className="flex flex-col gap-0.5 border-b border-stroke-subtle py-3 last:border-b-0"
        >
          <span className="text-label">
            <Bar className="w-12" />
          </span>
          <span className="text-body-sm">
            <Bar className={at % 2 ? 'w-44' : 'w-60'} />
          </span>
        </div>
      ))}
    </Skeleton>
  );
}
