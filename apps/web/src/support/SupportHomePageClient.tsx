'use client';

import type { SupportTicketListResponse } from '@repo/shared/support';
import { useState } from 'react';
import { SupportHomeScreen, toInquiryRows } from '@/screens/support';
import type { LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { supportApi } from './api/supportApi';
import { faqsKeep, latestInquiriesKeep } from './keptReads';
import { useOpenPageVisitor } from '@/hooks/useOpenPageVisitor';

const toRows = ({ items }: SupportTicketListResponse) => toInquiryRows(items, new Date());

/** The help center home's controller (/support): the FAQ for everyone, and the newest inquiries for a member. */
export default function SupportHomePageClient({ mayBeSignedIn }: { mayBeSignedIn: boolean }) {
  const { viewer, ownReads, refuse, retrySession } = useOpenPageVisitor(
    servicePaths.support,
    mayBeSignedIn,
  );
  const faqs = usePageRead(supportApi.faqs, { keep: faqsKeep });
  const latest = usePageRead(supportApi.latestInquiries, {
    keep: latestInquiriesKeep,
    when: ownReads === 'read',
    onRefused: refuse,
  });
  // A check that failed keeps the member's own values from being read, like a read that failed: the last ones stay under
  // that failure while it is checked again, until they are read.
  const [checksAgain, setChecksAgain] = useState(false);
  const { state, unchecked } = latest;
  const checkFailed = ownReads === 'failed';
  const shown: LoadState<SupportTicketListResponse> =
    state.status === 'ready' && !state.failed && unchecked && (checkFailed || checksAgain)
      ? { ...state, failed: true, retrying: checkFailed ? undefined : true }
      : checkFailed && state.status !== 'ready'
        ? { status: 'unavailable' }
        : state;
  return (
    <SupportHomeScreen
      viewer={viewer}
      reads={{
        faqs: readAs(faqs.state, ({ items }) => items),
        inquiries: ownReads === 'none' ? undefined : readAs(shown, toRows),
      }}
      onRetryFaqs={faqs.retry}
      onRetryInquiries={() => {
        if (!checkFailed) return latest.retry();
        setChecksAgain(true);
        retrySession();
      }}
    />
  );
}
