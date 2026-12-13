'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { accountApi } from '@/auth/api';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import {
  DevicesScreen,
  mapDeviceLogoutRefusal,
  type DeviceList,
  type DevicesNotice,
} from '@/screens/account/devices';
import { isReconsentRefusal, isSignedOutRefusal } from '@/screens/account';
import { loginPathFor, reconsentPathFor } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { accountPaths } from '@/screens/ui/model/accountPaths';

const PATH = accountPaths.devices;

// The device list's controller (/account/devices). The signed-in page gate decides the screen; the list is read once
// the gate's session check said signed in (that check renews the login cookie) and again on '다시 불러오기'. Ending
// another device asks in its row first; the device leaves the list when its login ended, and also when the service
// says it was not another device's login any more (ended elsewhere meanwhile), with a line that says which. A session
// that ended goes to the login and the reconsent gate to the reconsent screen, both coming back here.
export default function AccountDevicesPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<DeviceList>({ status: 'loading' });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [ending, setEnding] = useState<string | null>(null);
  const [notice, setNotice] = useState<DevicesNotice | null>(null);
  const [now, setNow] = useState(() => new Date());
  const { focus, askFocus } = useFocusRequests<'notice'>();

  const leave = useCallback(
    (to: 'login' | 'reconsent') =>
      replace((to === 'login' ? loginPathFor(PATH) : reconsentPathFor(PATH)) as Route),
    [replace],
  );

  const { signedIn } = page;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    accountApi.listSessions(controller.signal).then(
      (answer) => {
        if (controller.signal.aborted) return;
        if (answer.ok) {
          setNow(new Date());
          setList({ status: 'ready', devices: answer.data });
        } else if (isSignedOutRefusal(answer)) leave('login');
        else if (isReconsentRefusal(answer)) leave('reconsent');
        else setList({ status: 'unavailable' });
      },
      () => {
        if (!controller.signal.aborted) setList({ status: 'unavailable' });
      },
    );
    return () => controller.abort();
  }, [attempt, leave, signedIn]);

  const remove = (id: string) =>
    setList((current) =>
      current.status === 'ready'
        ? { status: 'ready', devices: current.devices.filter((device) => device.id !== id) }
        : current,
    );

  async function handleConfirm(id: string) {
    if (ending !== null || list.status !== 'ready') return;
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
    } else if (failed.kind === 'reconsent') {
      leave('reconsent');
      return;
    } else if (failed.kind === 'gone') {
      remove(id);
      setNotice({ kind: 'gone' });
    } else {
      setNotice({ kind: failed.kind === 'network' ? 'network' : 'failed' });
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
      notice={notice}
      focus={focus}
      onAsk={(id) => {
        setConfirming(id);
        setNotice(null);
      }}
      onCancel={() => setConfirming(null)}
      onConfirm={(id) => void handleConfirm(id)}
      onRetry={() => {
        setList({ status: 'loading' });
        setAttempt((current) => current + 1);
      }}
    />
  );
}
