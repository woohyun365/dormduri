'use client';

import type { ReactNode } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { FormMessage } from '@/screens/ui/form';
import { useNextRowFocus } from '@/screens/ui/list';
import type { MoreRead } from '../model/safetyRows';

// A list read twenty at a time with its more button.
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
  const { listRef, onAsk } = useNextRowFocus(hasMore, more);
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
            onAsk();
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
