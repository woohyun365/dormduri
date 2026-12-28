'use client';

import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { secondaryButton, tallPrimaryButton } from '@/screens/ui/controls/buttons';
import { EmptyState, LoadStatus, WaitingMark } from '@/screens/ui/feedback';
import { FormMessage, type AuthPalette } from '@/screens/ui/form';
import { BottomAction } from '@/screens/ui/frame';
import { useNextRowFocus } from '@/screens/ui/list';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { ActivityPage, serviceRoute, type RestrictedBar } from '@/screens/ui/nav';
import { inquiriesCopy, supportCopy } from '../model/supportCopy';
import type { InquiryPage } from '../model/supportRows';
import { InquiryRows } from './InquiryRows';

/** Reading the next page: not asked, running, or failed (the button asks again). */
export type MoreRead = 'idle' | 'pending' | 'failed';

const newInquiry = serviceRoute(servicePaths.newInquiry);

// The member's inquiries (/support/inquiries), newest first with their state, twenty at a time and more under the
// list (the list contract's cursor). A row opens the inquiry. The first row a next page brought takes the focus, as
// the button goes away with the last page. On a phone the way to write one stands under the thumb; from md it is on the
// help center's home, a menu away (Owner 2026-12-28).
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
      current="inquiries"
      viewer={{ signedIn: true, unreadCount, restricted }}
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      title={inquiriesCopy.title}
    >
      <LoadStatus status={phaseOf(inquiries)} copy={inquiriesCopy.load} onRetry={onRetry}>
        <WaitingMark />
      </LoadStatus>
      {inquiries.status !== 'ready' ? null : inquiries.value.rows.length === 0 ? (
        <EmptyState
          plain
          icon={Inbox}
          title={supportCopy.mineEmpty.title}
          description={supportCopy.mineEmpty.detail}
          action={
            restricted ? undefined : (
              <Link href={newInquiry} className={`${secondaryButton} max-md:hidden`}>
                {supportCopy.write}
              </Link>
            )
          }
        />
      ) : (
        <Pages page={inquiries.value} more={more} onMore={onMore} />
      )}
      {restricted ? null : (
        <div className="md:hidden">
          <BottomAction>
            <Link href={newInquiry} className={tallPrimaryButton}>
              {supportCopy.write}
            </Link>
          </BottomAction>
        </div>
      )}
    </ActivityPage>
  );
}

function Pages({ page, more, onMore }: { page: InquiryPage; more: MoreRead; onMore?: () => void }) {
  const { listRef, onAsk } = useNextRowFocus(page.hasMore, more);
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
          onClick={() => {
            if (pending) return;
            onAsk();
            onMore?.();
          }}
          aria-disabled={pending ? 'true' : undefined}
          className={`${secondaryButton} self-center`}
        >
          {pending ? inquiriesCopy.loadingMore : inquiriesCopy.more}
        </button>
      ) : null}
    </div>
  );
}
