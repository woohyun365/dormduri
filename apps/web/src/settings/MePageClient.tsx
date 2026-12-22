'use client';

import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { mePaths, MeScreen, toMeSummary } from '@/screens/settings';
import { readAs } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

/** The member's own hub's controller (/me). */
export default function MePageClient() {
  const { page, member, retry } = useMember(mePaths.hub);
  const unreadCount = useUnreadNotifications(page.signedIn);
  return (
    <GatedPage page={page}>
      <MeScreen me={readAs(member, toMeSummary)} unreadCount={unreadCount} onRetry={retry} />
    </GatedPage>
  );
}
