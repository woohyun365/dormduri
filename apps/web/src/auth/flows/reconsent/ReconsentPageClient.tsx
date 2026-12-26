'use client';

import type { LegalPendingConsent } from '@repo/legal-contract';
import type { Route } from 'next';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { authApi, reconsentApi } from '@/auth/api';
import {
  leaveFor,
  leaveForLanding,
  useAuthSession,
  useFocusRequests,
  useSubmitWait,
} from '@/auth/hooks';
import { isRestrictedRefusal } from '@/screens/account';
import { loginPathFor, RESTRICTED_PATH, type SubmitFailure } from '@/screens/auth';
import {
  ReconsentScreen,
  firstUncheckedConsent,
  keepOwedChecks,
  mapReconsentRefusal,
  reconsentReturnTarget,
  type ReconsentChecks,
  type ReconsentDocuments,
  type ReconsentFailure,
  type ReconsentFocusTarget,
  type ReconsentLogoutState,
  type ReconsentSubmitState,
} from '@/screens/auth/reconsent';
import { SessionRecoveryScreen } from '@/screens/auth/session-recovery';
import { afterSkeleton } from '@/hooks/skeletonRest';
import { SLOW_READ_MS } from '@/hooks/usePageRead';

// The reconsent page's controller (/reconsent, AU-R156). The documents owed are the service's answer, not the session's
// mark: an empty list sends the member on to the address's `next` (the arrival screen without one) with a full load, so
// the pages that check the session server-side read it fresh. Agreeing records every version the screen showed at once;
// what the service still answers as owed (a version that changed meanwhile, LB-R11) comes back with the boxes of what
// stayed the same still checked. Not signed in: the login, which brings the member back here when consent is still
// owed. A session check that failed: the recovery screen. The documents are read once the session check said signed in,
// as that check renews the login cookie. While a changed version is read again the boxes and the button stay busy, so
// the versions already refused are not sent twice. A suspended or banned member goes to the restriction's page, as no
// consent is asked of them until it ends (AU-R164). Logging out cuts a session check still running, as on the arrival
// screen.
export default function ReconsentPageClient() {
  const { replace } = useRouter();
  const searchParams = useSearchParams();
  const target = reconsentReturnTarget(searchParams.get('next'));
  const session = useAuthSession();
  const restricted = session.restriction !== undefined;
  const [retried, setRetried] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [documents, setDocuments] = useState<ReconsentDocuments>({ status: 'loading' });
  const [checks, setChecks] = useState<ReconsentChecks>({});
  const [stale, setStale] = useState(false);
  const [submit, setSubmit] = useState<ReconsentSubmitState>('idle');
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const [logout, setLogout] = useState<ReconsentLogoutState>('idle');
  const wait = useSubmitWait();
  const { focus, askFocus } = useFocusRequests<ReconsentFocusTarget>();

  const toLogin = useCallback(() => replace(loginPathFor(target) as Route), [replace, target]);
  const toRestriction = useCallback(() => replace(RESTRICTED_PATH as Route), [replace]);

  const settle = useCallback(
    (pending: readonly LegalPendingConsent[]) => {
      if (pending.length === 0) {
        setSubmit('leaving');
        leaveFor(target);
        return;
      }
      setDocuments({ status: 'ready', pending });
      setChecks((current) => keepOwedChecks(pending, current));
    },
    [target],
  );

  useEffect(() => {
    if (session.status === 'unauthenticated') toLogin();
    else if (restricted) toRestriction();
  }, [session.status, restricted, toLogin, toRestriction]);

  const signedIn = session.status === 'authenticated' && !restricted;
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    // A submit that met a changed version waits for this read before the button counts again.
    const release = () => setSubmit((current) => (current === 'pending' ? 'idle' : current));
    const slow = setTimeout(
      () =>
        setDocuments((current) => (current.status === 'loading' ? { status: 'slow' } : current)),
      SLOW_READ_MS,
    );
    reconsentApi
      .getPending(controller.signal)
      .then(
        (answer) =>
          afterSkeleton(() => {
            if (controller.signal.aborted) return;
            release();
            if (answer.ok) settle(answer.data);
            else if (answer.status === 401) toLogin();
            else if (isRestrictedRefusal(answer)) toRestriction();
            else setDocuments({ status: 'unavailable' });
          }),
        () =>
          afterSkeleton(() => {
            if (controller.signal.aborted) return;
            release();
            setDocuments({ status: 'unavailable' });
          }),
      )
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [attempt, settle, signedIn, toLogin, toRestriction]);

  const send = async (ids: readonly string[]) => {
    try {
      const answer = await reconsentApi.record(ids);
      return answer.ok
        ? ({ ok: true, pending: answer.data } as const)
        : ({ ok: false, failure: mapReconsentRefusal(answer) } as const);
    } catch {
      return { ok: false, failure: { kind: 'network' } satisfies ReconsentFailure } as const;
    }
  };

  async function handleSubmit() {
    if (documents.status !== 'ready' || submit !== 'idle') return;
    if (firstUncheckedConsent(documents.pending, checks) !== null) return;
    setFailure(null);
    setStale(false);
    setSubmit('pending');
    const answer = await send(documents.pending.map(({ document }) => document.id));
    if (answer.ok) {
      setSubmit('idle');
      if (answer.pending.length > 0) {
        setStale(true);
        askFocus('stale');
      }
      settle(answer.pending);
      return;
    }
    const { failure: failed } = answer;
    if (failed.kind === 'stale') {
      // The submit stays pending until the documents are read again (the read's effect releases it).
      setStale(true);
      askFocus('stale');
      setAttempt((current) => current + 1);
      return;
    }
    setSubmit('idle');
    if (failed.kind === 'signed-out') {
      toLogin();
    } else if (failed.kind === 'restricted') {
      toRestriction();
    } else {
      setFailure(failed);
      wait.start(failed);
      askFocus('result');
    }
  }

  async function handleLogout() {
    setLogout('pending');
    session.cancel();
    const loggedOut = await authApi.logout().then(
      ({ success }) => success,
      () => false,
    );
    if (loggedOut) leaveForLanding();
    else setLogout('failed');
  }

  if (session.status === 'unauthenticated' || restricted) return null;
  if (session.status === 'unavailable' || (session.status === 'loading' && retried)) {
    return (
      <SessionRecoveryScreen
        check={session.status === 'loading' ? 'running' : retried ? 'failed-again' : 'idle'}
        onRetry={() => {
          setRetried(true);
          session.retry();
        }}
      />
    );
  }
  return (
    <ReconsentScreen
      documents={documents}
      checks={checks}
      stale={stale}
      result={wait.resultOf(failure)}
      submit={submit}
      focus={focus}
      logout={logout}
      onCheck={(versionId, checked) => {
        setChecks((current) => ({ ...current, [versionId]: checked }));
        setFailure(null);
      }}
      onSubmit={() => void handleSubmit()}
      onRetry={() => {
        setDocuments({ status: 'loading' });
        setAttempt((current) => current + 1);
      }}
      onLogout={() => void handleLogout()}
    />
  );
}
