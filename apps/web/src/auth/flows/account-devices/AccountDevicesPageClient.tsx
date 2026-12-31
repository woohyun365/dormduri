'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { accountApi, type AccountRefusal } from '@/auth/api';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import {
  devicesCopy,
  DevicesScreen,
  mapDeviceLogoutRefusal,
  mapOthersLogoutRefusal,
  type DevicesNotice,
  type OthersQuestion,
} from '@/screens/account/devices';
import { isReconsentRefusal, isRestrictedRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor, RESTRICTED_PATH } from '@/screens/auth';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { sayDone } from '@/done/doneNotice';
import { usePageRead } from '@/hooks/usePageRead';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import { devicesKeep } from '@/auth/devicesKeep';

const PATH = accountPaths.devices;
const AWAY = {
  login: loginPathFor(PATH),
  reconsent: reconsentPathFor(PATH),
  restricted: RESTRICTED_PATH,
} as const;

// The device list's controller (/account/devices). The signed-in page gate decides the screen; the list is read once
// the gate's session check said signed in (that check renews the login cookie) and again on '다시 불러오기'. Ending
// another device asks first; the device leaves the list when its login ended, and also when the service
// says it was not another device's login any more (ended elsewhere meanwhile), and the member is told which. A session
// that ended goes to the login and the reconsent gate to the reconsent screen, both coming back here; an account that was
// suspended or banned meanwhile goes to the restriction's page. Ending every other
// device asks first; once it ended, the other devices leave the list, the count is said, and the list
// is read again without the loading line (a read that fails then keeps the list shown). The tab keeps the list for the next
// visit, but not past a read that failed: a login ended elsewhere must not look open (Owner 2026-12-26). A failed answer is read again
// the same way, since the service may have ended them before the answer was lost. One question is open at a time.
export default function AccountDevicesPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const unreadCount = useUnreadNotifications(page.signedIn);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [othersQuestion, setOthersQuestion] = useState<OthersQuestion>('closed');
  const [notice, setNotice] = useState<DevicesNotice | null>(null);
  const { focus, askFocus } = useFocusRequests<'notice' | 'title'>();

  const leave = useCallback((to: keyof typeof AWAY) => replace(AWAY[to] as Route), [replace]);

  const refused = useCallback(
    (answer: AccountRefusal) => {
      if (isSignedOutRefusal(answer)) leave('login');
      else if (isRestrictedRefusal(answer)) leave('restricted');
      else if (isReconsentRefusal(answer)) leave('reconsent');
      else return false;
      return true;
    },
    [leave],
  );
  const { state, retry, readAgain, change } = usePageRead(accountApi.listSessions, {
    keep: devicesKeep,
    when: page.signedIn,
    onRefused: refused,
  });
  const devices = state.status === 'ready' ? state.value : null;
  const remove = (id: string) => change((shown) => shown.filter((device) => device.id !== id));

  async function handleConfirm(id: string) {
    if (ending !== null || othersQuestion === 'ending') return;
    const device = devices?.find((candidate) => candidate.id === id);
    if (!device) return;
    setEnding(id);
    const failed = await accountApi.revokeSession(id).then(
      (answer) => (answer.ok ? null : mapDeviceLogoutRefusal(answer)),
      () => ({ kind: 'network' }) as const,
    );
    setEnding(null);
    setConfirming(null);
    if (!failed) {
      remove(id);
      setNotice(null);
      sayDone(devicesCopy.loggedOut(device.deviceName));
      askFocus('title');
      return;
    } else if (failed.kind === 'signed-out') {
      leave('login');
      return;
    } else if (failed.kind === 'reconsent' || failed.kind === 'restricted') {
      leave(failed.kind);
      return;
    } else if (failed.kind === 'gone') {
      remove(id);
      setNotice({ kind: 'gone' });
    } else {
      setNotice({ kind: failed.kind === 'network' ? 'network' : 'failed', id });
    }
    askFocus('notice');
  }

  async function handleConfirmOthers() {
    if (ending !== null || othersQuestion !== 'asking' || !devices) return;
    setOthersQuestion('ending');
    const answer = await accountApi.revokeOtherSessions().then(
      (result) => (result.ok ? result.data : mapOthersLogoutRefusal(result)),
      () => ({ kind: 'network' }) as const,
    );
    setOthersQuestion('closed');
    if ('revokedCount' in answer) {
      change((shown) => shown.filter((device) => device.current));
      readAgain();
      if (answer.revokedCount > 0) {
        setNotice(null);
        sayDone(devicesCopy.loggedOutOthers(answer.revokedCount));
        askFocus('title');
        return;
      }
      setNotice({ kind: 'none' });
    } else if (answer.kind === 'signed-out') {
      leave('login');
      return;
    } else if (answer.kind === 'reconsent' || answer.kind === 'restricted') {
      leave(answer.kind);
      return;
    } else {
      // The service may have ended them before the answer was lost, so the list is read again behind the notice.
      setNotice({ kind: answer.kind === 'network' ? 'network' : 'failed' });
      readAgain();
    }
    askFocus('notice');
  }

  if (page.view === 'none') return null;
  return (
    <DevicesScreen
      list={state.status === 'ready' ? { status: 'ready', devices: state.value } : state}
      now={new Date()}
      confirming={confirming}
      ending={ending}
      othersQuestion={othersQuestion}
      notice={notice}
      focus={focus}
      onAsk={(id) => {
        if (othersQuestion === 'ending') return;
        setConfirming(id);
        setOthersQuestion('closed');
        setNotice(null);
      }}
      onCancel={() => {
        setConfirming(null);
        setOthersQuestion('closed');
      }}
      onConfirm={(id) => void handleConfirm(id)}
      onRetry={retry}
      onAskOthers={() => {
        if (ending !== null) return;
        setOthersQuestion('asking');
        setConfirming(null);
        setNotice(null);
      }}
      onConfirmOthers={() => void handleConfirmOthers()}
      unreadCount={unreadCount}
    />
  );
}
