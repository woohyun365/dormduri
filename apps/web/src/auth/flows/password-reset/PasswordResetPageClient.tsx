'use client';

import { useCallback } from 'react';
import { authApi } from '@/auth/api';
import { useHydrated, useRedirectIfAuthenticated } from '@/auth/hooks';
import { sayDone } from '@/done/doneNotice';
import {
  mapLoginRouteStatus,
  PasswordResetCompleteStep,
  PasswordResetFrame,
} from '@/screens/auth/password-reset';
import { usePasswordResetFlow } from './hooks/usePasswordResetFlow';
import { EmailStep } from './steps/EmailStep';
import { PasswordStep, type ResetPasswordFn } from './steps/PasswordStep';

// The password reset page's controller: which step shows. The first step shows while the session is checked; a
// signed-in member goes to the arrival screen. Sending the new password cuts a check still running, as its late answer
// could set the cookies the reset just cleared.
export default function PasswordResetPageClient() {
  const hydrated = useHydrated();
  const { sessionStatus, cancelSessionCheck } = useRedirectIfAuthenticated();
  const flow = usePasswordResetFlow();
  const { step } = flow;
  const resetPassword = useCallback<ResetPasswordFn>(
    (email, newPassword) => {
      cancelSessionCheck();
      return authApi.resetPassword(email, newPassword);
    },
    [cancelSessionCheck],
  );

  return (
    <PasswordResetFrame complete={step.id === 'complete'} step={step.id}>
      {step.id === 'email' ? (
        <EmailStep
          flow={flow}
          restarted={step.restarted}
          redirecting={sessionStatus === 'authenticated'}
          preparing={!hydrated}
        />
      ) : null}
      {step.id === 'password' ? (
        <PasswordStep
          email={step.email}
          verifiedUntil={step.verifiedUntil}
          resetPassword={resetPassword}
          onComplete={flow.complete}
          onRestart={flow.restart}
        />
      ) : null}
      {step.id === 'complete' ? <PasswordResetCompleteStep arrived onLogin={sayChanged} /> : null}
    </PasswordResetFrame>
  );
}

/** Over the login the member goes on to; read again there, it is not said again. */
function sayChanged() {
  const status = mapLoginRouteStatus('success');
  if (status) sayDone(status.title, status.message);
}
