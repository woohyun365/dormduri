'use client';

import { SUPPORT_ACCOUNT_WITHDRAWAL_REQUEST_ID } from '@repo/shared/support';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAuthSession, useFocusRequests, useSignedInPage } from '@/auth/hooks';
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
// inquiry's page takes this page's place in the history.
export default function WithdrawalRequestPageClient() {
  const { replace } = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH });
  const { bar, restriction, leaving, refused } = useRestrictedOnly(session, PATH);
  const [submit, setSubmit] = useState<WithdrawalSubmit>({ status: 'idle' });
  const { focus, askFocus } = useFocusRequests<'result'>();

  function fail(failure: WithdrawalSubmit) {
    setSubmit(failure);
    askFocus('result');
  }

  async function handleSubmit() {
    setSubmit({ status: 'pending' });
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
      fail(
        failure.kind === 'limited'
          ? { status: 'limited', until: formatWaitEnd(failure.retryAt, new Date()) }
          : { status: 'failed' },
      );
    }
  }

  if (leaving) return null;
  return (
    <GatedPage page={page}>
      <WithdrawalRequestScreen
        restriction={restriction?.status ?? null}
        bar={bar}
        submit={submit}
        focus={focus}
        onSubmit={() => void handleSubmit()}
      />
    </GatedPage>
  );
}
