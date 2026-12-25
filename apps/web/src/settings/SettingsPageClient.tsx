'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';
import { accountApi, authApi } from '@/auth/api';
import { leaveForLanding } from '@/auth/hooks';
import { useNoticeRecord } from '@/hooks/useNoticeRecord';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  SettingsScreen,
  settingsPaths,
  toSettingsAccount,
  type LogoutState,
} from '@/screens/settings';
import { isReading } from '@/screens/ui/model/loadState';
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { GatedPage } from '@/components/GatedPage';

// The settings hub's controller (/settings). Logging out is the arrival screen's: it cuts a session check still
// running and the reads that can run one (the notices', the recovery address's), whose late answer could set the cookies
// again, and leaves for the landing page with a full load; a failure stays here and says so. The recovery address has its
// own read: its row opens its page while that runs and after it failed.
export default function SettingsPageClient() {
  const { session, page, member, retry } = useMember(settingsPaths.hub);
  const { stopRecord, allowRecord } = useNoticeRecord();
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [logout, setLogout] = useState<LogoutState>('idle');
  const { state: recovery } = usePageRead(accountApi.readRecoveryEmail, {
    when: page.signedIn && logout !== 'pending',
  });

  async function handleLogout() {
    // Now, not after this handler: the recovery address's read is cut before the logout goes out.
    flushSync(() => setLogout('pending'));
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
        account={readAs(member, (values) =>
          toSettingsAccount(
            values,
            recovery.status === 'ready'
              ? recovery.value
              : isReading(recovery.status)
                ? recovery.status
                : undefined,
          ),
        )}
        unreadCount={unreadCount}
        logout={logout}
        onLogout={() => void handleLogout()}
        onRetry={retry}
      />
    </GatedPage>
  );
}
