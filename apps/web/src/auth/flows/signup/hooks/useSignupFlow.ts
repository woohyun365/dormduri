'use client';

import { useCallback, useEffect, useReducer, useState } from 'react';
import {
  AUTH_VERIFICATION_GRANT_TTL_SECONDS,
  type SignupRequest,
  type SignupResponse,
} from '@repo/account-contract';
import type { ActiveLegalDocumentsBundleResponse } from '@repo/legal-contract';
import { useAuthCountdown } from '@/auth/hooks';
import {
  EMPTY_SIGNUP_ACCOUNT,
  EMPTY_SIGNUP_CONSENT,
  consentForDocuments,
  createSignupRequest,
  initialSignupFlowState,
  mapSignupFailure,
  signupFlowReducer,
  type SignupAccountData,
  type SignupConsent,
  type SignupConsentChecks,
  type SignupFailure,
  type SignupSubmitResult,
} from '@/screens/auth';

export type SignupFn = (request: SignupRequest) => Promise<SignupResponse>;

type WaitKind = Extract<SignupFailure, { retryAfterSeconds: number }>['kind'];

/** The filled account data as a request; null when the school step left something open. */
function requestOf(
  email: string,
  account: SignupAccountData,
  acceptances: NonNullable<SignupConsent['acceptances']>,
): SignupRequest | null {
  const { nickname, password, gender, campus, collegeCode, birthYear } = account;
  if (!gender || !campus || !collegeCode || birthYear === null) return null;
  return createSignupRequest({
    email,
    password,
    nickname,
    gender,
    campus,
    collegeCode,
    birthYear,
    legalAcceptances: acceptances,
  });
}

/**
 * What signup holds from step to step: the address, the consents with the document versions they were given for, the
 * account data and where the member stands (`signupFlowReducer`). Nothing of it leaves the page's memory before the
 * submit. `signup` sends it.
 */
export function useSignupFlow({ signup }: { signup: SignupFn }) {
  const [state, dispatch] = useReducer(signupFlowReducer, initialSignupFlowState);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState<SignupConsent>(EMPTY_SIGNUP_CONSENT);
  const [account, setAccount] = useState<SignupAccountData>(EMPTY_SIGNUP_ACCOUNT);
  // The wait a refused submit came with. It runs on while the member edits or goes a step back.
  const submitWait = useAuthCountdown();
  const [waitKind, setWaitKind] = useState<WaitKind>('capacity');

  const expireEmailProof = useCallback(() => {
    setConsent(EMPTY_SIGNUP_CONSENT);
    setAccount(EMPTY_SIGNUP_ACCOUNT);
    dispatch({ type: 'EMAIL_PROOF_EXPIRED' });
  }, []);

  // The proof of the address has its own lifetime, so signup goes back to the first step when it ends instead of
  // failing at the submit. A page that comes back from the background may have missed its timer.
  useEffect(() => {
    if (!state.emailVerifiedAt || state.currentStepId === 'COMPLETE') return;

    const expiresAt =
      new Date(state.emailVerifiedAt).getTime() + AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000;
    const expireIfNeeded = () => {
      if (Date.now() >= expiresAt) expireEmailProof();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') expireIfNeeded();
    };
    const timeoutId = window.setTimeout(expireIfNeeded, Math.max(0, expiresAt - Date.now()));

    window.addEventListener('focus', expireIfNeeded);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('focus', expireIfNeeded);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [expireEmailProof, state.currentStepId, state.emailVerifiedAt]);

  const readDocuments = useCallback((bundle: ActiveLegalDocumentsBundleResponse) => {
    setConsent((current) => consentForDocuments(current, bundle));
  }, []);

  const dropConsent = useCallback(() => setConsent(EMPTY_SIGNUP_CONSENT), []);

  const reconfirmConsent = () => {
    dropConsent();
    dispatch({ type: 'LEGAL_ACCEPTANCES_STALE' });
  };

  /** Sends the signup. Answers with the failure the last step shows, or null when the member moved to another step. */
  const submit = async (): Promise<SignupFailure | null> => {
    const request = consent.acceptances ? requestOf(email, account, consent.acceptances) : null;
    if (!request) {
      reconfirmConsent();
      return null;
    }

    dispatch({ type: 'SUBMIT_STARTED' });
    let failure: SignupFailure;
    try {
      const result = await signup(request);
      if (result.success) {
        dispatch({ type: 'SUBMIT_SUCCEEDED' });
        return null;
      }
      if (result.code === 'AUTH_LEGAL_ACCEPTANCE_STALE') {
        reconfirmConsent();
        return null;
      }
      failure = mapSignupFailure(result);
    } catch {
      failure = { kind: 'network' };
    }

    if (failure.kind === 'verification_expired') {
      expireEmailProof();
      return null;
    }
    if (failure.kind === 'capacity' || failure.kind === 'throttled') {
      setWaitKind(failure.kind);
      submitWait.start(failure.retryAfterSeconds);
    }
    dispatch({ type: 'SUBMIT_FAILED', failure });
    return failure;
  };

  const { failure } = state;
  const submitResult: SignupSubmitResult | null = submitWait.isActive
    ? { kind: waitKind, waitSeconds: submitWait.countdown }
    : // The capacity sentence holds no time, so it stays after the wait, until the next try or edit; the submission
      // limit's says the signup is held, which stops being true.
      failure?.kind === 'network' || failure?.kind === 'server' || failure?.kind === 'capacity'
      ? { kind: failure.kind, waitSeconds: 0 }
      : null;

  return {
    state,
    email,
    consent,
    account,
    submitResult,
    isSubmitting: state.submitStatus === 'submitting',
    /** Something is typed, picked or agreed to that leaving would throw away. */
    hasProgress:
      state.currentStepId !== 'COMPLETE' &&
      (email.trim() !== '' ||
        Object.values(consent.checks).some(Boolean) ||
        Object.values(account).some((value) => value !== null && value !== '')),
    goNext: () => dispatch({ type: 'GO_NEXT' }),
    goBack: () => dispatch({ type: 'GO_BACK' }),
    changeEmail: (value: string) => {
      setEmail(value);
      dispatch({ type: 'FAILURE_CLEARED' });
    },
    /** The address has its code: it is what signs up, and the next step opens. */
    verifyEmail: (verified: string) => {
      setEmail(verified);
      dispatch({ type: 'EMAIL_VERIFIED', verifiedAt: new Date().toISOString() });
      dispatch({ type: 'GO_NEXT' });
    },
    restartEmailEntry: () => dispatch({ type: 'EMAIL_ENTRY_RESTARTED' }),
    expireEmailProof,
    changeChecks: (checks: SignupConsentChecks) => {
      setConsent((current) => ({ ...current, checks }));
      dispatch({ type: 'LEGAL_RECONFIRMATION_STARTED' });
    },
    readDocuments,
    dropConsent,
    changeAccount: (patch: Partial<SignupAccountData>) => {
      setAccount((current) => ({ ...current, ...patch }));
      dispatch({ type: 'FAILURE_CLEARED' });
    },
    submit,
  };
}

export type SignupFlow = ReturnType<typeof useSignupFlow>;
