'use client';

import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { primaryButton, secondaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { ListSkeleton } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, crumbs, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { inquiriesCopy, supportCopy } from '../model/supportCopy';
import type { InquiryPage } from '../model/supportRows';
import { InquiryRows } from './InquiryRows';

/** Reading the next page: not asked, running, or failed (the button asks again). */
export type MoreRead = 'idle' | 'pending' | 'failed';

// The member's inquiries (/support/inquiries), newest first with their state, twenty at a time and more under the
// list (the list contract's cursor). A row opens the inquiry. The first row a next page brought takes the focus, as
// the button goes away with the last page.
export function InquiriesScreen({
  inquiries,
  unreadCount,
  restricted,
  more = 'idle',
  onMore,
  onRetry,
  palette = 'auto',
}: {
  inquiries: LoadState<InquiryPage>;
  unreadCount: number;
  /** The bar of a suspended or banned member, who writes only from the restriction's page. */
  restricted?: RestrictedBar;
  more?: MoreRead;
  onMore?: () => void;
  onRetry?: () => void;
  palette?: AuthPalette;
}) {
  return (
    <ActivityPage
      current="support"
      viewer={{ signedIn: true, unreadCount, restricted }}
      homeHref={AUTH_ARRIVAL_PATH}
      back={[crumbs.support]}
      palette={palette}
      title={inquiriesCopy.title}
      headerAction={
        <div className="w-full sm:w-auto">
          <Link href={serviceRoute(servicePaths.newInquiry)} className={`${primaryButton} px-6`}>
            {supportCopy.write}
          </Link>
        </div>
      }
    >
      <LoadStatus status={phaseOf(inquiries)} copy={inquiriesCopy.load} onRetry={onRetry}>
        <ListSkeleton rows={5} meta trailing />
      </LoadStatus>
      {inquiries.status !== 'ready' ? null : inquiries.value.rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={supportCopy.mineEmpty.title}
          description={supportCopy.mineEmpty.detail}
        />
      ) : (
        <Pages page={inquiries.value} more={more} onMore={onMore} />
      )}
    </ActivityPage>
  );
}

function Pages({ page, more, onMore }: { page: InquiryPage; more: MoreRead; onMore?: () => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const seen = useRef(page.rows.length);
  const count = page.rows.length;
  useEffect(() => {
    if (count > seen.current) {
      listRef.current?.querySelectorAll<HTMLAnchorElement>('li > a')[seen.current]?.focus();
    }
    seen.current = count;
  }, [count]);
  const pending = more === 'pending';
  return (
    <div className="flex flex-col gap-4">
      <div ref={listRef}>
        <InquiryRows rows={page.rows} label={inquiriesCopy.title} />
      </div>
      {more === 'failed' ? (
        <FormMessage detail={inquiriesCopy.moreFailed.detail}>
          {inquiriesCopy.moreFailed.title}
        </FormMessage>
      ) : null}
      {page.hasMore ? (
        <button
          type="button"
          onClick={pending ? undefined : onMore}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} self-center`}
        >
          {pending ? inquiriesCopy.loadingMore : inquiriesCopy.more}
        </button>
      ) : null}
    </div>
  );
}
