'use client';

import { SIGNUP_VERIFICATION_CODE_TTL_SECONDS } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useEmailCode } from '@/auth/hooks';
import { SignupEmailStep } from '@/screens/auth/signup';
import type { SignupFlow } from '../hooks/useSignupFlow';

export interface EmailStepProps {
  flow: SignupFlow;
  sessionUnavailable: boolean;
  redirecting: boolean;
  preparing: boolean;
}

// Step 1: the code hook asks for and checks the code, the flow keeps the address.
export function EmailStep({ flow, sessionUnavailable, redirecting, preparing }: EmailStepProps) {
  const { state, email } = flow;
  const code = useEmailCode({
    email,
    refusedEmail:
      state.failure?.kind === 'field_error' ? state.failure.fieldErrors.email : undefined,
    lifetimeSeconds: SIGNUP_VERIFICATION_CODE_TTL_SECONDS,
    request: authApi.sendSignupCode,
    verify: authApi.verifyEmailCode,
    onVerified: flow.verifyEmail,
  });

  return (
    <SignupEmailStep
      email={email}
      onEmailChange={(value) => {
        flow.changeEmail(value);
        code.editEmail();
      }}
      code={code.state}
      verified={state.isEmailVerified}
      returned={
        state.recoveryReason === 'EMAIL_PROOF_EXPIRED'
          ? 'proof-expired'
          : state.failure?.kind === 'already_registered'
            ? 'already-registered'
            : state.failure?.kind === 'not_invited'
              ? 'not-invited'
              : null
      }
      sessionUnavailable={sessionUnavailable}
      redirecting={redirecting}
      preparing={preparing}
      arrived={state.hasMoved}
      onNext={flow.goNext}
      onRequestCode={() => {
        // The code request answers the beta refusal again in its own box, so the box of the submit goes.
        if (state.failure?.kind === 'not_invited') flow.clearFailure();
        code.requestCode();
      }}
      onVerifyCode={code.verifyCode}
      onCodeChange={code.changeCode}
      onReenterEmail={() => {
        flow.restartEmailEntry();
        code.reenterEmail();
      }}
    />
  );
}
