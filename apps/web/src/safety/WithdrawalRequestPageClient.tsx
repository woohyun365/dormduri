'use client';

import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { askSession } from '@/auth/api';
import { useAuthCountdown, useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import {
  mapWithdrawalRefusal,
  WithdrawalRequestScreen,
  withdrawalCopy,
  type WithdrawalFocusTarget,
  type WithdrawalSubmit,
} from '@/screens/safety';
import { formatWaitEnd, inquirySent } from '@/screens/support';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { withdrawalRequestApi } from './api/withdrawalRequestApi';
import { useRestrictedOnly } from './hooks/useRestrictedOnly';

const PATH = servicePaths.withdrawalRequest;

// The withdrawal request's controller (/restricted/withdrawal). The service checks the password and makes the request an
// inquiry of the personal data kind, so the operators find it and answer in it; the sent inquiry's page takes this page's
// place in the history. The page stands whole before the session check answers, so a request pressed meanwhile waits for
// that answer, and goes out only for a member who is restricted. Over the limit of inquiries or of tries at the password
// the button is off until the time the service told, and on again then without opening the page anew.
export default function WithdrawalRequestPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const { bar, leaving, refused } = useRestrictedOnly(session, PATH);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [submit, setSubmit] = useState<WithdrawalSubmit>({ status: 'idle' });
  const limit = useAuthCountdown();
  const { focus, askFocus } = useFocusRequests<WithdrawalFocusTarget>();
  // The words of a limit leave with it: they stop being true.
  const limitOver = submit.status === 'limited' && submit.held && !limit.isActive;

  function fail(failure: WithdrawalSubmit) {
    setSubmit(failure);
    askFocus('result');
  }

  function failField(message: string) {
    setSubmit({ status: 'idle' });
    setError(message);
    askFocus('password');
  }

  async function handleSubmit() {
    if (!password) return failField(withdrawalCopy.passwordEmpty);
    setError(undefined);
    setSubmit({ status: 'pending' });
    if (!session.restriction) {
      const checked = await askSession({ once: true });
      if (checked === null) return fail({ status: 'network' });
      // The page sends anyone else away on the same answer.
      if (checked.status !== 'authenticated' || !checked.restriction) return;
    }
    const answer = await withdrawalRequestApi.send(password).catch(() => null);
    if (!answer) fail({ status: 'network' });
    else if (answer.ok) {
      const { done, next } = inquirySent('PRIVACY_REQUEST', true);
      sayDone(done, next);
      replace(`${inquiryPath(answer.data.ticketId)}?sent=1` as Route);
    } else if (!refused(answer)) {
      const failure = mapWithdrawalRefusal(answer, new Date());
      if (failure.kind === 'wrongPassword') return failField(withdrawalCopy.wrongPassword);
      // The restriction ended while the page stood open, so the member can withdraw alone.
      if (failure.kind === 'notRestricted') return replace(AUTH_ARRIVAL_PATH);
      if (failure.kind === 'failed') return fail({ status: 'failed' });
      // A device whose clock runs ahead reads that time as past: the words stay and the button is on.
      const seconds = Math.ceil((new Date(failure.retryAt).getTime() - Date.now()) / 1000);
      if (seconds > 0) limit.start(seconds);
      fail({
        status: 'limited',
        until: formatWaitEnd(failure.retryAt, new Date()),
        held: seconds > 0,
      });
    }
  }

  if (leaving) return null;
  return (
    <GatedPage page={page}>
      <WithdrawalRequestScreen
        bar={bar}
        password={password}
        error={error}
        submit={limitOver ? { status: 'idle' } : submit}
        focus={focus}
        onChange={(value) => {
          setPassword(value);
          setError(undefined);
        }}
        onSubmit={() => void handleSubmit()}
      />
    </GatedPage>
  );
}
