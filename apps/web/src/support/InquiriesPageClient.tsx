'use client';

import { useState } from 'react';
import { useAuthSession, useRestrictedBar, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { InquiriesScreen, toInquiryRows, type MoreRead } from '@/screens/support';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useSendAway } from '@/hooks/useSendAway';
import { GatedPage } from '@/components/GatedPage';
import { supportApi } from './api/supportApi';
import { inquiriesKeep } from './keptReads';

const PATH = servicePaths.inquiries;

/** The controller of the member's inquiries (/support/inquiries): twenty at a time, the next ones under the list. */
export default function InquiriesPageClient() {
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const restricted = useRestrictedBar(session);
  const unreadCount = useUnreadNotifications(page.signedIn && !restricted);
  const sendAway = useSendAway(PATH);
  const { state, retry, extend, latest } = usePageRead(supportApi.inquiries, {
    keep: inquiriesKeep,
    when: page.signedIn,
    onRefused: sendAway,
  });
  const [more, setMore] = useState<MoreRead>('idle');

  async function handleMore() {
    setMore('pending');
    const read = await latest();
    if (!read) return setMore('failed');
    const cursor = read.pageInfo.nextCursor;
    if (cursor === null) return setMore('idle');
    const answer = await supportApi.moreInquiries(cursor).catch(() => null);
    if (answer?.ok) {
      const { items, pageInfo } = answer.data;
      // An inquiry that got a message since the first page moved to the top; it stays where it was listed first.
      extend((read) => {
        const listed = new Set(read.items.map(({ id }) => id));
        return { items: [...read.items, ...items.filter(({ id }) => !listed.has(id))], pageInfo };
      });
      setMore('idle');
    } else if (!answer || !sendAway(answer)) setMore('failed');
  }

  return (
    <GatedPage page={page}>
      <InquiriesScreen
        inquiries={readAs(state, ({ items, pageInfo }) => ({
          rows: toInquiryRows(items, new Date()),
          hasMore: pageInfo.nextCursor !== null,
        }))}
        unreadCount={unreadCount}
        restricted={restricted}
        more={more}
        onMore={() => void handleMore()}
        onRetry={() => {
          setMore((at) => (at === 'failed' ? 'idle' : at));
          retry();
        }}
      />
    </GatedPage>
  );
}
