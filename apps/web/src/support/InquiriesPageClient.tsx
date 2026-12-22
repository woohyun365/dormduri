'use client';

import { useState } from 'react';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/notifications/hooks/useNotificationFeed';
import { InquiriesScreen, toInquiryRows, type MoreRead } from '@/screens/support';
import { servicePaths } from '@/screens/ui/model/servicePaths';
import { readAs, useSendAway } from '@/settings/hooks/useMember';
import { GatedPage } from '@/settings/SignedInGate';
import { supportApi } from './api/supportApi';
import { useSupportRead } from './hooks/useSupportRead';

const PATH = servicePaths.inquiries;

/** The controller of the member's inquiries (/support/inquiries): twenty at a time, the next ones under the list. */
export default function InquiriesPageClient() {
  const page = useSignedInPage(useAuthSession(), { path: PATH });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const sendAway = useSendAway(PATH);
  const { state, retry, change } = useSupportRead(supportApi.inquiries, {
    when: page.signedIn,
    onRefused: sendAway,
  });
  const [more, setMore] = useState<MoreRead>('idle');

  async function handleMore() {
    const cursor = state.status === 'ready' ? state.value.pageInfo.nextCursor : null;
    if (cursor === null) return;
    setMore('pending');
    const answer = await supportApi.moreInquiries(cursor).catch(() => null);
    if (answer?.ok) {
      const { items, pageInfo } = answer.data;
      // An inquiry that got a message since the first page moved to the top; it stays where it was listed first.
      change((read) => {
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
        more={more}
        onMore={() => void handleMore()}
        onRetry={retry}
      />
    </GatedPage>
  );
}
