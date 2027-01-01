'use client';

import { useCallback, useEffect } from 'react';
import { authApi } from '@/auth/api';
import { leaveForLanding, useHydrated, useRedirectIfAuthenticated } from '@/auth/hooks';
import { sendEntrySignal, stopEntrySignals } from '@/observability/entry/entry-signal.client';
import { SignupCompleteStep, SignupExitDialog, SignupFrame } from '@/screens/auth/signup';
import { useSignupExitGuard } from './hooks/useSignupExitGuard';
import { useSignupFlow, type SignupFn } from './hooks/useSignupFlow';
import { AcademicStep } from './steps/AcademicStep';
import { ConsentStep } from './steps/ConsentStep';
import { CredentialsStep } from './steps/CredentialsStep';
import { EmailStep } from './steps/EmailStep';

// The signup page's controller: which step shows, what it holds from step to step and the question on leaving. The
// first step shows while the session is checked, so a new member can start at once; a signed-in member goes to the
// arrival screen. Sending the signup cuts a check still running, as its late answer could clear the cookies the signup
// just set, and stops the entry signals, as a late answer would bring back the cookie the signup clears. The journey
// watches the page and the count hears of it only once the check finds a visitor who is not signed in, so a member
// passing through to the arrival screen is not counted.
export default function SignupPageClient() {
  const hydrated = useHydrated();
  const { sessionStatus, cancelSessionCheck } = useRedirectIfAuthenticated();
  const signup = useCallback<SignupFn>(
    (request) => {
      cancelSessionCheck();
      stopEntrySignals();
      return authApi.signup(request);
    },
    [cancelSessionCheck],
  );
  const isVisitor = sessionStatus === 'unauthenticated';
  const flow = useSignupFlow({ signup, watchJourney: isVisitor });
  useEffect(() => {
    if (isVisitor) sendEntrySignal('signup_opened');
  }, [isVisitor]);
  const exit = useSignupExitGuard({
    shouldWarn: flow.hasProgress,
    goHome: leaveForLanding,
  });

  return (
    <SignupFrame
      complete={flow.state.currentStepId === 'COMPLETE'}
      step={flow.state.currentStepId}
      onHomeClick={exit.onHomeClick}
    >
      {flow.state.currentStepId === 'EMAIL_VERIFICATION' ? (
        <EmailStep
          flow={flow}
          redirecting={sessionStatus === 'authenticated'}
          preparing={!hydrated}
        />
      ) : null}
      {flow.state.currentStepId === 'LEGAL_CONSENT' ? <ConsentStep flow={flow} /> : null}
      {flow.state.currentStepId === 'ACCOUNT_CREDENTIALS' ? <CredentialsStep flow={flow} /> : null}
      {flow.state.currentStepId === 'ACADEMIC_IDENTITY' ? <AcademicStep flow={flow} /> : null}
      {flow.state.currentStepId === 'COMPLETE' ? (
        <SignupCompleteStep nickname={flow.account.nickname} arrived />
      ) : null}
      {exit.isAsking ? <SignupExitDialog onStay={exit.stay} onLeave={exit.leave} /> : null}
    </SignupFrame>
  );
}
