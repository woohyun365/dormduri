'use client';

import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { mePaths, ProfileScreen, toProfileAccount } from '@/screens/settings';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { currentUserApi } from './api/currentUserApi';
import { useMember } from './hooks/useMember';
import { profileBasicsKeep } from './keptReads';
import { GatedPage } from '@/components/GatedPage';

/**
 * The member's own profile's controller (/me/profile). Whether the campus and the gender can be corrected is a read beside
 * the member's: their rows stay locked while it runs and after it failed.
 */
export default function ProfilePageClient() {
  const { page, member, retry } = useMember(mePaths.profile);
  const { state: basics } = usePageRead(currentUserApi.readBasics, {
    keep: profileBasicsKeep,
    when: page.signedIn,
  });
  const unreadCount = useUnreadNotifications(page.signedIn);
  return (
    <GatedPage page={page}>
      <ProfileScreen
        account={readAs(member, (values) =>
          toProfileAccount(values, basics.status === 'ready' ? basics.value : undefined),
        )}
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
