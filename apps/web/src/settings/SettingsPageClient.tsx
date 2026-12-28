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
import { readAs, usePageRead } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { recoveryEmailKeep } from './keptReads';
import { GatedPage } from '@/components/GatedPage';

// The settings hub's controller (/settings). The one place to log out (Owner 2026-12-28): it cuts a session check
// still running and the reads that can run one (the notices', the recovery address's), whose late answer could set the
// cookies again, and leaves for the landing page with a full load; a failure stays here and says so. The unread count's read
// can run one as well and is not cut: the service ends the login whatever renews it meanwhile (AU-R106), so cookies from
// such a late answer open nothing. The recovery address has its
// own read: its row opens its page while that runs and after it failed. The account box waits for it only while its first
// attempt runs: once that got no answer the box shows the rest, and the address when it comes.
export default function SettingsPageClient() {
  const { session, page, member, retry } = useMember(settingsPaths.hub);
  const { stopRecord, allowRecord } = useNoticeRecord();
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [logout, setLogout] = useState<LogoutState>('idle');
  const { state: recovery, unanswered } = usePageRead(accountApi.readRecoveryEmail, {
    keep: recoveryEmailKeep,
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
      session.resume();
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
              : recovery.status === 'loading' && !unanswered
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
