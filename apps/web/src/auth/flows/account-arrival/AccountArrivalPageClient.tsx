'use client';

import type { LegalRevisionNotice } from '@repo/legal-contract';
import { useAuthSession, useSignedInPage } from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { usePageRead } from '@/hooks/usePageRead';
import { noticesKeep, readNotices } from '@/notices/noticeReads';
import { useArrivalNotices } from '@/notices/useArrivalNotices';
import { ArrivalScreen } from '@/screens/account';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { toNoticePage } from '@/screens/notices';

const everyKind = noticesKeep(null);
const newest = (signal: AbortSignal) => readNotices(null, signal);

// The arrival page's controller (/account). The signed-in page gate decides the screen (useSignedInPage): signed in,
// the arrival screen with the revision line the route read; not signed in, the login screen that comes back here
// afterwards; waiting for reconsent, the reconsent screen. A login state not confirmed yet leaves the screen as it is.
// The service notices stand under the bar and open a window over the screen, and the newest stand in it: the notice
// list's own first page, which everyone reads, so it does not wait for the session check. A list that could not be read
// leaves only the way to it.
export default function AccountArrivalPageClient({
  revisionNotices = [],
}: {
  revisionNotices?: readonly LegalRevisionNotice[];
}) {
  const page = useSignedInPage(useAuthSession(), { path: AUTH_ARRIVAL_PATH });
  const notices = useArrivalNotices(page.signedIn);
  const unreadCount = useUnreadNotifications(page.signedIn);
  const { state: list } = usePageRead(newest, { keep: everyKind });

  if (page.view === 'none') return null;
  return (
    <ArrivalScreen
      revisionNotices={revisionNotices}
      notices={
        list.status === 'ready'
          ? toNoticePage(list.value, new Date()).rows
          : list.status === 'loading'
            ? null
            : undefined
      }
      unreadCount={unreadCount}
      topNotice={notices.topNotice}
      overlay={notices.overlay}
    />
  );
}
