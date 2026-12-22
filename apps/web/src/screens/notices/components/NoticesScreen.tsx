'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import type { NoticeSeverity } from '@repo/shared/notices';
import { Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { RevisionNoticeBand } from '@/screens/ui/frame';
import type { LoadState } from '@/screens/ui/model/loadState';
import { toRevisionLines } from '@/screens/ui/model/revisionNotices';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute, type ActivityViewer } from '@/screens/ui/nav';
import { noticesCopy } from '../model/noticeCopy';
import type { NoticePage } from '../model/noticeRows';
import { KindNav } from './KindNav';
import { NoticeRows } from './NoticeRows';

/** Reading the next page: not asked, running, or failed (the button asks again). */
export type MoreRead = 'idle' | 'pending' | 'failed';

// The notices (/notices), public (Owner OUX-Q13): newest first, a kind filter on top, twenty at a time and more under
// the list. A row opens the notice. A member sees it in frame A, someone not logged in in one column with a login link.
// Over the bar the revision line of the landing and the arrival screen, when a legal document has a version announced
// (Owner NCR-Q11); the notice band under the bar is the layout's.
export function NoticesScreen({
  viewer,
  severity = null,
  notices,
  more = 'idle',
  onMore,
  onRetry,
  revisionNotices = [],
  palette = 'auto',
}: {
  viewer: ActivityViewer;
  /** The kind in the address. */
  severity?: NoticeSeverity | null;
  notices: LoadState<NoticePage>;
  more?: MoreRead;
  onMore?: () => void;
  onRetry?: () => void;
  /** The announced versions the public reading API answered; none without an answer. */
  revisionNotices?: readonly LegalRevisionNotice[];
  palette?: AuthPalette;
}) {
  return (
    <ActivityPage
      current="notices"
      viewer={viewer}
      homeHref="/"
      palette={palette}
      aboveBar={(width) => (
        <RevisionNoticeBand
          lines={toRevisionLines(revisionNotices)}
          inner={`mx-auto box-content px-gutter lg:px-10 ${width}`}
        />
      )}
      title={noticesCopy.title}
      description={noticesCopy.description}
    >
      <KindNav current={severity} />
      {notices.status !== 'ready' ? (
        <LoadStatus phase={notices.status} copy={noticesCopy.load} onRetry={onRetry} />
      ) : notices.value.rows.length === 0 ? (
        severity === null ? (
          <EmptyState
            icon={Megaphone}
            title={noticesCopy.empty.title}
            description={noticesCopy.empty.detail}
          />
        ) : (
          <EmptyState
            icon={Megaphone}
            title={noticesCopy.emptyKind.title}
            description={noticesCopy.emptyKind.detail}
            action={
              <Link href={serviceRoute(servicePaths.notices)} className={secondaryButton}>
                {noticesCopy.emptyKind.action}
              </Link>
            }
          />
        )
      ) : (
        <Pages page={notices.value} more={more} onMore={onMore} />
      )}
    </ActivityPage>
  );
}

// The rows read so far. The first row a next page brought takes the keyboard, as the button goes away with the last
// page. A last page that brought no new row leaves it on the row over the button.
function Pages({ page, more, onMore }: { page: NoticePage; more: MoreRead; onMore?: () => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const count = page.rows.length;
  const { hasMore } = page;
  const seen = useRef({ count, hasMore });
  useEffect(() => {
    const before = seen.current;
    const isOver = before.hasMore && !hasMore;
    if (count > before.count || isOver) {
      const links = listRef.current?.querySelectorAll<HTMLAnchorElement>('li > a');
      links?.[Math.min(before.count, count - 1)]?.focus();
    }
    seen.current = { count, hasMore };
  }, [count, hasMore]);
  const pending = more === 'pending';
  return (
    <div className="flex flex-col gap-4">
      <div ref={listRef}>
        <NoticeRows rows={page.rows} />
      </div>
      {more === 'failed' ? (
        <FormMessage detail={noticesCopy.moreFailed.detail}>
          {noticesCopy.moreFailed.title}
        </FormMessage>
      ) : null}
      {page.hasMore ? (
        <button
          type="button"
          onClick={pending ? undefined : onMore}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} self-center`}
        >
          {pending ? noticesCopy.loadingMore : noticesCopy.more}
        </button>
      ) : null}
    </div>
  );
}
