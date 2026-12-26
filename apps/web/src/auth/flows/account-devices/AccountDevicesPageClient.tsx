'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { accountApi } from '@/auth/api';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import {
  DevicesScreen,
  mapDeviceLogoutRefusal,
  mapOthersLogoutRefusal,
  type DeviceList,
  type DevicesNotice,
  type OthersQuestion,
} from '@/screens/account/devices';
import { isReconsentRefusal, isRestrictedRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor, RESTRICTED_PATH } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { accountPaths } from '@/screens/ui/model/accountPaths';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { SLOW_READ_MS } from '@/hooks/usePageRead';

const PATH = accountPaths.devices;
const AWAY = {
  login: loginPathFor(PATH),
  reconsent: reconsentPathFor(PATH),
  restricted: RESTRICTED_PATH,
} as const;

// The device list's controller (/account/devices). The signed-in page gate decides the screen; the list is read once
// the gate's session check said signed in (that check renews the login cookie) and again on '다시 불러오기'. Ending
// another device asks in its row first; the device leaves the list when its login ended, and also when the service
// says it was not another device's login any more (ended elsewhere meanwhile), with a line that says which. A session
// that ended goes to the login and the reconsent gate to the reconsent screen, both coming back here; an account that was
// suspended or banned meanwhile goes to the restriction's page. Ending every other
// device asks under the list first; once it ended, the other devices leave the list, the count is said, and the list
// is read again without the loading line (a read that fails then keeps the list shown). A failed answer is read again
// the same way, since the service may have ended them before the answer was lost. One question is open at a time.
export default function AccountDevicesPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const [read, setRead] = useState({ attempt: 0, quiet: false });
  const [list, setList] = useState<DeviceList>({ status: 'loading' });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [othersQuestion, setOthersQuestion] = useState<OthersQuestion>('closed');
  const [notice, setNotice] = useState<DevicesNotice | null>(null);
  const [now, setNow] = useState(() => new Date());
  const { focus, askFocus } = useFocusRequests<'notice'>();

  const leave = useCallback((to: keyof typeof AWAY) => replace(AWAY[to] as Route), [replace]);

  const { signedIn } = page;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const slow = setTimeout(
      () => setList((current) => (current.status === 'loading' ? { status: 'slow' } : current)),
      SLOW_READ_MS,
    );
    accountApi
      .listSessions(controller.signal)
      .then(
        (answer) =>
          afterSkeleton(() => {
            if (controller.signal.aborted) return;
            if (answer.ok) {
              setNow(new Date());
              setList({ status: 'ready', devices: answer.data });
            } else if (isSignedOutRefusal(answer)) leave('login');
            else if (isRestrictedRefusal(answer)) leave('restricted');
            else if (isReconsentRefusal(answer)) leave('reconsent');
            else if (!read.quiet) setList({ status: 'unavailable' });
          }),
        () =>
          afterSkeleton(() => {
            if (!controller.signal.aborted && !read.quiet) setList({ status: 'unavailable' });
          }),
      )
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [read, leave, signedIn]);

  const remove = (id: string) =>
    setList((current) =>
      current.status === 'ready'
        ? { status: 'ready', devices: current.devices.filter((device) => device.id !== id) }
        : current,
    );

  async function handleConfirm(id: string) {
    if (ending !== null || othersQuestion === 'ending' || list.status !== 'ready') return;
    const device = list.devices.find((candidate) => candidate.id === id);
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
      setNotice({ kind: 'ended', device: device.deviceName });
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
      setNotice({ kind: failed.kind === 'network' ? 'network' : 'failed' });
    }
    askFocus('notice');
  }

  async function handleConfirmOthers() {
    if (ending !== null || othersQuestion !== 'asking' || list.status !== 'ready') return;
    setOthersQuestion('ending');
    const answer = await accountApi.revokeOtherSessions().then(
      (result) => (result.ok ? result.data : mapOthersLogoutRefusal(result)),
      () => ({ kind: 'network' }) as const,
    );
    setOthersQuestion('closed');
    if ('revokedCount' in answer) {
      setList((current) =>
        current.status === 'ready'
          ? { status: 'ready', devices: current.devices.filter((device) => device.current) }
          : current,
      );
      setNotice({ kind: 'ended-others', count: answer.revokedCount });
      setRead((current) => ({ attempt: current.attempt + 1, quiet: true }));
    } else if (answer.kind === 'signed-out') {
      leave('login');
      return;
    } else if (answer.kind === 'reconsent' || answer.kind === 'restricted') {
      leave(answer.kind);
      return;
    } else {
      // The service may have ended them before the answer was lost, so the list is read again behind the notice.
      setNotice({ kind: answer.kind === 'network' ? 'network' : 'failed' });
      setRead((current) => ({ attempt: current.attempt + 1, quiet: true }));
    }
    askFocus('notice');
  }

  if (page.view === 'none') return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <DevicesScreen
      list={list}
      now={now}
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
      onRetry={() => {
        setList({ status: 'loading' });
        setRead((current) => ({ attempt: current.attempt + 1, quiet: false }));
      }}
      onAskOthers={() => {
        if (ending !== null) return;
        setOthersQuestion('asking');
        setConfirming(null);
        setNotice(null);
      }}
      onConfirmOthers={() => void handleConfirmOthers()}
    />
  );
}
