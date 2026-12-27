'use client';

import type { AccountDeletionReason } from '@repo/account-contract';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { accountApi } from '@/auth/api';
import {
  leaveForLanding,
  useAuthSession,
  useFocusRequests,
  useSignedInPage,
  useSubmitWait,
} from '@/auth/hooks';
import { useUnreadNotifications } from '@/hooks/useUnreadNotifications';
import {
  DeleteAccountDoneScreen,
  DeleteAccountScreen,
  deleteCopy,
  mapDeleteAccountRefusal,
  type DeleteAccountFailure,
  type DeleteAccountFocusTarget,
} from '@/screens/account/delete';
import { loginPathFor, RESTRICTED_PATH, type SubmitFailure } from '@/screens/auth';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { accountPaths } from '@/screens/ui/model/accountPaths';

const PATH = accountPaths.delete;

// Leaving the service's controller (/account/delete). The signed-in page gate decides the screen and lets a member who
// owes reconsent stay (AU-R156: leaving is one of the two ways out of the reconsent screen). The password is checked
// for being entered here and against the account by the service. '탈퇴하기' only opens the question; its answer sends the
// request, and the service's answer then closes the question and says where to look
// (src/screens/account/model/deleteAccount.ts). Why the member leaves is kept here only, over a refused try too, and
// goes with the request when one is chosen. Once the account is gone the BFF has cleared the cookies, so the
// session check is cut first and the screen says it is done, with the way to the landing as a full load.
export default function AccountDeletePageClient() {
  const router = useRouter();
  const session = useAuthSession();
  const page = useSignedInPage(session, { path: PATH, allowPendingReconsent: true });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [reason, setReason] = useState<AccountDeletionReason | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [synthetic, setSynthetic] = useState(false);
  const [done, setDone] = useState(false);
  // Nothing to count for a member who owes reconsent, whom the service refuses, or once the account is gone.
  const unreadCount = useUnreadNotifications(page.signedIn && !session.reconsentRequired && !done);
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const wait = useSubmitWait();
  const { focus, askFocus } = useFocusRequests<DeleteAccountFocusTarget>();

  const send = async (): Promise<DeleteAccountFailure | null> => {
    try {
      const answer = await (reason === null
        ? accountApi.deleteAccount(password)
        : accountApi.deleteAccount(password, reason));
      return answer.ok ? null : mapDeleteAccountRefusal(answer);
    } catch {
      return { kind: 'network' };
    }
  };

  // The question stays until the page the member is sent to takes over: closing it goes back one history entry
  // (useBackDismiss), and Next.js drops a navigation still on its way when a return comes.
  const leaving = page.view === 'none';

  function handleSubmit() {
    if (submitting || blocked) return;
    if (!password) {
      setError(deleteCopy.passwordEmpty);
      askFocus('password');
      return;
    }
    setError(undefined);
    setConfirming(true);
  }

  // The focus goes to the button even when Enter in the field opened the question.
  function handleCancel() {
    if (leaving) return;
    setConfirming(false);
    askFocus('submit');
  }

  async function handleConfirm() {
    if (submitting || leaving) return;
    setFailure(null);
    setSynthetic(false);
    setSubmitting(true);
    session.cancel();
    const failed = await send();
    // Sent away with the question open, as above.
    if (failed?.kind === 'signed-out') {
      router.replace(loginPathFor(PATH) as Route);
      return;
    }
    if (failed?.kind === 'restricted') {
      router.replace(RESTRICTED_PATH as Route);
      return;
    }
    setSubmitting(false);
    setConfirming(false);
    if (!failed || failed.kind === 'gone') {
      setDone(true);
    } else if (failed.kind === 'wrong-password') {
      setError(deleteCopy.wrongPassword);
      askFocus('password');
    } else if (failed.kind === 'season-blocked') {
      setBlocked(true);
      askFocus('blocked');
    } else if (failed.kind === 'synthetic') {
      setSynthetic(true);
      askFocus('result');
    } else {
      setFailure(failed);
      wait.start(failed);
      askFocus('result');
    }
  }

  if (done) return <DeleteAccountDoneScreen onHome={leaveForLanding} />;
  if (leaving && !confirming) return null;
  if (page.view === 'recovery') {
    return <SessionRecoveryScreen check={page.recovery} onRetry={page.retry} />;
  }
  return (
    <DeleteAccountScreen
      password={password}
      error={error}
      result={wait.resultOf(failure)}
      blocked={blocked}
      synthetic={synthetic}
      confirming={confirming}
      reason={reason}
      submitting={submitting}
      focus={focus}
      onChange={(value) => {
        setPassword(value);
        setError(undefined);
        setFailure(null);
        setSynthetic(false);
      }}
      onSubmit={handleSubmit}
      onReasonChange={setReason}
      onConfirm={() => void handleConfirm()}
      onCancel={handleCancel}
      unreadCount={unreadCount}
    />
  );
}
