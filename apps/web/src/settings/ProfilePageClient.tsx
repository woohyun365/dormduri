'use client';

import { useUnreadNotifications } from '@/notifications/hooks/useNotificationFeed';
import { mePaths, ProfileScreen, toProfileAccount } from '@/screens/settings';
import { readAs, useMember } from './hooks/useMember';
import { GatedPage } from './SignedInGate';

/** The member's own profile's controller (/me/profile). */
export default function ProfilePageClient() {
  const { page, member, retry } = useMember(mePaths.profile);
  const unreadCount = useUnreadNotifications(page.signedIn);
  return (
    <GatedPage page={page}>
      <ProfileScreen
        account={readAs(member, toProfileAccount)}
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
