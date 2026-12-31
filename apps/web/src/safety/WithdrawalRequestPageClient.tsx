'use client';

import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { askSession } from '@/auth/api';
import { useAuthCountdown, useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
import { GatedPage } from '@/components/GatedPage';
import { sayDone } from '@/done/doneNotice';
import { WithdrawalRequestScreen, withdrawalCopy, type WithdrawalSubmit } from '@/screens/safety';
import { formatWaitEnd, inquirySent, mapInquiryRefusal } from '@/screens/support';
import { inquiryPath, servicePaths } from '@/screens/ui/model/servicePaths';
import { supportApi } from '@/support/api/supportApi';
import { useRestrictedOnly } from './hooks/useRestrictedOnly';

const PATH = servicePaths.withdrawalRequest;

// The withdrawal request's controller (/restricted/withdrawal). The request is an inquiry of the personal data kind that
// says it is one (`SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID`), so the operators find it and answer in it; the sent
// inquiry's page takes this page's place in the history. The page stands whole before the session check answers, so a
// request pressed meanwhile waits for that answer, and goes out only for a member who is restricted. Over the limit of
// inquiries the button is off until the time the service told, and on again then without opening the page anew.
export default function WithdrawalRequestPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const { bar, leaving, refused } = useRestrictedOnly(session, PATH);
  const [submit, setSubmit] = useState<WithdrawalSubmit>({ status: 'idle' });
  const limit = useAuthCountdown();
  const { focus, askFocus } = useFocusRequests<'result'>();
  // The words of a limit leave with it: they stop being true.
  const limitOver = submit.status === 'limited' && submit.held && !limit.isActive;

  function fail(failure: WithdrawalSubmit) {
    setSubmit(failure);
    askFocus('result');
  }

  async function handleSubmit() {
    setSubmit({ status: 'pending' });
    if (!session.restriction) {
      const checked = await askSession({ once: true });
      if (checked === null) return fail({ status: 'network' });
      // The page sends anyone else away on the same answer.
      if (checked.status !== 'authenticated' || !checked.restriction) return;
    }
    const answer = await supportApi
      .create({
        category: 'PRIVACY_REQUEST',
        relatedEntityId: SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID,
        ...withdrawalCopy.inquiry,
        emailReplyConsent: false,
      })
      .catch(() => null);
    if (!answer) fail({ status: 'network' });
    else if (answer.ok) {
      const { id, category } = answer.data.ticket;
      const { done, next } = inquirySent(category, true);
      sayDone(done, next);
      replace(`${inquiryPath(id)}?sent=1` as Route);
    } else if (!refused(answer)) {
      const failure = mapInquiryRefusal(answer);
      if (failure.kind !== 'limited') return fail({ status: 'failed' });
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
        submit={limitOver ? { status: 'idle' } : submit}
        focus={focus}
        onSubmit={() => void handleSubmit()}
      />
    </GatedPage>
  );
}
