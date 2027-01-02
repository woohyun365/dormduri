'use client';

import type { ProfileBasicsEditState } from '@repo/account-contract';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { mePaths, ProfileScreen, toProfileAccount } from '@/screens/settings';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import type { LoadState } from '@/screens/ui/model/loadState';
import { currentUserApi } from './api/currentUserApi';
import { useMember } from './hooks/useMember';
import { profileBasicsKeep } from './keptReads';
import { GatedPage } from '@/components/GatedPage';

const unknown: ProfileBasicsEditState = { campusBlock: null, genderBlock: null };
const chancesOf = (read: LoadState<ProfileBasicsEditState>) =>
  read.status === 'ready' ? read.value : read.status === 'unavailable' ? unknown : undefined;

/**
 * The member's own profile's controller (/me/profile). Whether the campus and the gender can be corrected is a read beside
 * the member's: their rows stay locked while it runs. After it failed the page does not know why a value would be held, so
 * the rows open their pages, which read it again and say so.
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
        account={readAs(member, (values) => toProfileAccount(values, chancesOf(basics)))}
        unreadCount={unreadCount}
        onRetry={retry}
      />
    </GatedPage>
  );
}
