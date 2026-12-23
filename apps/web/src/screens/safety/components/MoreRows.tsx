'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { FormMessage } from '@/screens/ui/form';
import type { MoreRead } from '../model/safetyRows';

// A list read twenty at a time with its more button. The button goes away with the last page, so the first row the
// asked page brought takes the focus; a list that grew or shrank for another reason moves nothing. Rows are told new by
// their elements and not by how many there were, since a row can leave while the page is read.
export function MoreRows({
  hasMore,
  more,
  copy,
  onMore,
  children,
}: {
  hasMore: boolean;
  more: MoreRead;
  copy: {
    readonly more: string;
    readonly loadingMore: string;
    readonly moreFailed: { readonly title: string; readonly detail: string };
  };
  onMore?: () => void;
  children: ReactNode;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const before = useRef<ReadonlySet<HTMLElement> | null>(null);
  const rows = () => [
    ...(listRef.current?.querySelectorAll<HTMLElement>('li > a, li > button') ?? []),
  ];
  useEffect(() => {
    const seen = before.current;
    if (seen === null) return;
    const first = rows().find((row) => !seen.has(row));
    if (!first) return;
    before.current = null;
    first.focus();
  });
  const pending = more === 'pending';
  return (
    <div className="flex flex-col gap-4">
      <div ref={listRef}>{children}</div>
      {more === 'failed' ? (
        <FormMessage detail={copy.moreFailed.detail}>{copy.moreFailed.title}</FormMessage>
      ) : null}
      {hasMore ? (
        <button
          type="button"
          onClick={() => {
            if (pending) return;
            before.current = new Set(rows());
            onMore?.();
          }}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} self-center`}
        >
          {pending ? copy.loadingMore : copy.more}
        </button>
      ) : null}
    </div>
  );
}
