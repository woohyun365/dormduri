'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';
import { accountApi, authApi } from '@/auth/api';
import { devicesKeep } from '@/auth/devicesKeep';
import { leaveForLanding } from '@/auth/hooks';
import { useNoticeRecord } from '@/hooks/useNoticeRecord';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  SettingsScreen,
  settingsPaths,
  toSettingsAccount,
  type LogoutState,
} from '@/screens/settings';
import { readAs, usePageRead, type PageRead } from '@/hooks/usePageRead';
import { useMember } from './hooks/useMember';
import { recoveryEmailKeep } from './keptReads';
import { GatedPage } from '@/components/GatedPage';

// The settings hub's controller (/settings). The one place to log out (Owner 2026-12-28): it cuts a session check
// still running and the page's own reads (the member's, the notices', the recovery address's, the devices'), which can run one
// whose late answer could set the cookies again, and leaves for the landing page with a full load; a failure stays here and says so. The unread count's read
// can run one as well and is not cut: the service ends the login whatever renews it meanwhile (AU-R106), so cookies from
// such a late answer open nothing. The recovery address and
// the devices each have their own read: their rows open their pages while those run and after they failed. The account rows
// wait for them only while their first attempts run: once one got no answer the rows show the rest, and its value when it
// comes.
export default function SettingsPageClient() {
  const [logout, setLogout] = useState<LogoutState>('idle');
  const reads = logout !== 'pending';
  const { session, page, member, retry } = useMember(settingsPaths.hub, { when: reads });
  const { stopRecord, allowRecord } = useNoticeRecord();
  const unreadCount = useUnreadNotifications(page.signedIn);
  const when = page.signedIn && reads;
  const recovery = usePageRead(accountApi.readRecoveryEmail, { keep: recoveryEmailKeep, when });
  const devices = usePageRead(accountApi.listSessions, { keep: devicesKeep, when });

  async function handleLogout() {
    // Now, not after this handler: the reads are cut before the logout goes out.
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
          toSettingsAccount(values, besides(recovery), besides(devices)),
        )}
        unreadCount={unreadCount}
        logout={logout}
        onLogout={() => void handleLogout()}
        onRetry={retry}
      />
    </GatedPage>
  );
}

/** A value read beside the member's: `loading` while its first attempt runs, left out while it is missing after that. */
function besides<T>({ state, unanswered }: { state: PageRead<T>; unanswered: boolean }) {
  if (state.status === 'ready') return state.value;
  return state.status === 'loading' && !unanswered ? state.status : undefined;
}
