'use client';

import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { ResultNote } from '@/screens/ui/form';
import { useNextRowFocus } from './useNextRowFocus';

// A list read a page at a time, with its way to more as the list's own last row: as wide as the list, under the one line
// that parts it from the rows, with no fill or box (Owner 2026-12-29). While the next page is read the row keeps its place
// and height and only its words change.
export function MoreRows({
  hasMore,
  more,
  copy,
  onMore,
  children,
}: {
  hasMore: boolean;
  /** Reading the next page: not asked, running, or failed (the button asks again). */
  more: 'idle' | 'pending' | 'failed';
  copy: {
    readonly more: string;
    readonly loadingMore: string;
    readonly moreFailed: { readonly title: string; readonly detail: string };
  };
  onMore?: () => void;
  children: ReactNode;
}) {
  const { listRef, onAsk } = useNextRowFocus(hasMore, more);
  const pending = more === 'pending';
  return (
    <div className="flex flex-col">
      <div ref={listRef}>{children}</div>
      {more === 'failed' ? (
        <div className="py-4">
          <ResultNote tone="danger" title={copy.moreFailed.title} detail={copy.moreFailed.detail} />
        </div>
      ) : null}
      {hasMore ? (
        // Its line lies on the one a list draws under its last row, so there is never a second.
        <button
          type="button"
          onClick={() => {
            if (pending) return;
            onAsk();
            onMore?.();
          }}
          aria-disabled={pending ? 'true' : undefined}
          className="-mt-px flex min-h-14.5 w-full items-center justify-center gap-1 border-t border-stroke-subtle text-body font-medium text-fg-quiet not-aria-disabled:hover:text-fg-neutral not-aria-disabled:active:text-fg-neutral focus-visible:focus-ring"
        >
          {pending ? copy.loadingMore : copy.more}
          {pending ? null : (
            <ChevronDown aria-hidden="true" className="size-5 text-fg-subtle-large" />
          )}
        </button>
      ) : null}
    </div>
  );
}
