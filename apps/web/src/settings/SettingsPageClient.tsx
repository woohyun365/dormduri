'use client';

import { useState } from 'react';
import { authApi } from '@/auth/api';
import { leaveForLanding } from '@/auth/hooks';
import { useNoticeRecord } from '@/hooks/useNoticeRecord';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  SettingsScreen,
  settingsPaths,
  toSettingsAccount,
  type LogoutState,
} from '@/screens/settings';
import { readAs } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

// The settings hub's controller (/settings). Logging out is the arrival screen's: it cuts a session check still
// running and the notices' calls that can run one, whose late answer could set the cookies again, and leaves for the
// landing page with a full load; a failure stays here and says so.
export default function SettingsPageClient() {
  const { session, page, member, retry } = useMember(settingsPaths.hub);
  const { stopRecord, allowRecord } = useNoticeRecord();
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [logout, setLogout] = useState<LogoutState>('idle');

  async function handleLogout() {
    setLogout('pending');
    session.cancel();
    stopRecord();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) leaveForLanding();
    else {
      setLogout('failed');
      allowRecord();
    }
  }

  return (
    <GatedPage page={page}>
      <SettingsScreen
        account={readAs(member, toSettingsAccount)}
        unreadCount={unreadCount}
        logout={logout}
        onLogout={() => void handleLogout()}
        onRetry={retry}
      />
    </GatedPage>
  );
}
