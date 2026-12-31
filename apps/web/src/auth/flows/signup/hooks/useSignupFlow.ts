'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  AUTH_VERIFICATION_GRANT_TTL_SECONDS,
  type AuthJourneySignalStep,
  type SignupRequest,
  type SignupResponse,
} from '@repo/account-contract';
import type { ActiveLegalDocumentsBundleResponse } from '@repo/legal-contract';
import { useSubmitWait } from '@/auth/hooks';
import { sendEntrySignal } from '@/observability/entry/entry-signal.client';
import {
  sendJourneySignal,
  watchJourneyScreen,
} from '@/observability/journey/journey-signal.client';
import { withActionSpan } from '@/observability/sentry/action-span';
import { isSubmitFailure } from '@/screens/auth';
import {
  EMPTY_SIGNUP_ACCOUNT,
  EMPTY_SIGNUP_CONSENT,
  consentForDocuments,
  createSignupRequest,
  initialSignupFlowState,
  mapSignupFailure,
  signupFlowReducer,
  signupStepNumber,
  type QuestionSide,
  type SignupAccountData,
  type SignupConsent,
  type SignupConsentChecks,
  type SignupFailure,
} from '@/screens/auth/signup';

export type SignupFn = (request: SignupRequest) => Promise<SignupResponse>;

type SignupStepId = (typeof initialSignupFlowState)['currentStepId'];
type JourneyStepSignals = Readonly<{ entered: AuthJourneySignalStep; left: AuthJourneySignalStep }>;

// The signup steps the journey counts in the browser, by the step id the flow keeps (D-PO7): reaching a step and
// leaving the page from it. Moving to another step is not leaving, and the finished signup is the API's to count.
const JOURNEY_SIGNALS: Readonly<Partial<Record<SignupStepId, JourneyStepSignals>>> = {
  EMAIL_VERIFICATION: {
    entered: 'signup_email_verification_entered',
    left: 'signup_email_verification_left',
  },
  LEGAL_CONSENT: { entered: 'signup_legal_consent_entered', left: 'signup_legal_consent_left' },
  ACCOUNT_CREDENTIALS: {
    entered: 'signup_account_credentials_entered',
    left: 'signup_account_credentials_left',
  },
  ACADEMIC_IDENTITY: {
    entered: 'signup_academic_identity_entered',
    left: 'signup_academic_identity_left',
  },
};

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
export function useSignupFlow({
  signup,
  watchJourney = false,
}: {
  signup: SignupFn;
  /**
   * Whether the journey watches the page: the page says so once its session check finds a visitor who is not signed
   * in. A signed-in member only passes through on the way to the arrival screen.
   */
  watchJourney?: boolean;
}) {
  const [state, dispatch] = useReducer(signupFlowReducer, initialSignupFlowState);
  const [email, setEmail] = useState('');
  const [consent, setConsent] = useState<SignupConsent>(EMPTY_SIGNUP_CONSENT);
  const [account, setAccount] = useState<SignupAccountData>(EMPTY_SIGNUP_ACCOUNT);
  const submitWait = useSubmitWait();
  // The nickname the service said is free, so a member who comes back to it unchanged is not made to ask again. A later
  // refusal takes it away.
  const [checkedNickname, setCheckedNickname] = useState<string | null>(null);
  // The side the shown step was reached from: back from a later one, or on from the one before; null at the start.
  const [place, setPlace] = useState<{ step: SignupStepId; from: QuestionSide }>({
    step: state.currentStepId,
    from: null,
  });
  if (place.step !== state.currentStepId) {
    const back = signupStepNumber(state.currentStepId) < signupStepNumber(place.step);
    setPlace({ step: state.currentStepId, from: back ? 'back' : 'next' });
  }

  const expireEmailProof = useCallback(() => {
    setConsent(EMPTY_SIGNUP_CONSENT);
    setAccount(EMPTY_SIGNUP_ACCOUNT);
    setCheckedNickname(null);
    dispatch({ type: 'EMAIL_PROOF_EXPIRED' });
  }, []);

  const isSubmitting = state.submitStatus === 'submitting';

  // The step the journey last heard of. The page's watch reads it when the member leaves.
  const journeyStepRef = useRef<SignupStepId>(state.currentStepId);
  useEffect(() => {
    if (journeyStepRef.current === state.currentStepId) return;
    journeyStepRef.current = state.currentStepId;
    if (!watchJourney) return;
    const signals = JOURNEY_SIGNALS[state.currentStepId];
    if (signals) sendJourneySignal(signals.entered);
  }, [state.currentStepId, watchJourney]);
  useEffect(() => {
    if (!watchJourney) return undefined;
    return watchJourneyScreen({
      entered: () => JOURNEY_SIGNALS[journeyStepRef.current]?.entered ?? null,
      left: () => JOURNEY_SIGNALS[journeyStepRef.current]?.left ?? null,
    });
  }, [watchJourney]);

  // The proof of the address has its own lifetime, so signup goes back to the first step when it ends instead of
  // failing at the submit. A page that comes back from the background may have missed its timer. A signup on its way
  // is left to its answer: the service may have taken the proof in time, and what was typed is still needed then.
  useEffect(() => {
    if (!state.emailVerifiedAt || isSubmitting || state.currentStepId === 'COMPLETE') return;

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
  }, [expireEmailProof, isSubmitting, state.currentStepId, state.emailVerifiedAt]);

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
      const result = await withActionSpan(
        'auth.signup.submit',
        () => signup(request),
        (answer) => (answer.success ? 'success' : 'rejected'),
      );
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
    if (isSubmitFailure(failure)) submitWait.start(failure);
    if (failure.kind === 'field_error' && failure.fieldErrors.nickname) setCheckedNickname(null);
    dispatch({ type: 'SUBMIT_FAILED', failure });
    return failure;
  };

  const { failure } = state;
  const submitResult = submitWait.resultOf(failure && isSubmitFailure(failure) ? failure : null);

  return {
    state,
    email,
    consent,
    account,
    submitResult,
    isSubmitting,
    arrivedFrom: place.from,
    checkedNickname,
    keepCheckedNickname: setCheckedNickname,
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
      sendEntrySignal('school_email_verified');
    },
    restartEmailEntry: () => dispatch({ type: 'EMAIL_ENTRY_RESTARTED' }),
    /** Lets the refusal of the submit go: a newer answer for the address takes its place. */
    clearFailure: () => dispatch({ type: 'FAILURE_CLEARED' }),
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
