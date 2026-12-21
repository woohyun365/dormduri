'use client';

import type { SupportTicketListResponse } from '@repo/shared/support';
import { SupportHomeScreen, toInquiryRows } from '@/screens/support';
import type { LoadState } from '@/screens/ui/model/loadState';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs } from '@/settings/hooks/useMember';
import { supportApi } from './api/supportApi';
import { useSupportRead } from './hooks/useSupportRead';
import { useSupportViewer } from './hooks/useSupportViewer';

const toRows = ({ items }: SupportTicketListResponse) => toInquiryRows(items, new Date());

/** The help center home's controller (/support): the FAQ for everyone, and the newest inquiries for a member. */
export default function SupportHomePageClient({ mayBeSignedIn }: { mayBeSignedIn: boolean }) {
  const { viewer, inquiries, refuse, retrySession } = useSupportViewer(
    servicePaths.support,
    mayBeSignedIn,
  );
  const faqs = useSupportRead(supportApi.faqs);
  const latest = useSupportRead(supportApi.latestInquiries, {
    when: inquiries === 'read',
    onRefused: refuse,
  });
  const shown: LoadState<SupportTicketListResponse> =
    inquiries === 'failed' ? { status: 'unavailable' } : latest.state;
  return (
    <SupportHomeScreen
      viewer={viewer}
      reads={{
        faqs: readAs(faqs.state, ({ items }) => items),
        inquiries: inquiries === 'none' ? undefined : readAs(shown, toRows),
      }}
      onRetryFaqs={faqs.retry}
      onRetryInquiries={inquiries === 'failed' ? retrySession : latest.retry}
    />
  );
}
