'use client';

import { RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS } from '@repo/account-contract';
import { authApi } from '@/auth/api';
import { useEmailCode } from '@/auth/hooks';
import { PasswordResetEmailStep } from '@/screens/auth/password-reset';
import type { PasswordResetFlow } from '../hooks/usePasswordResetFlow';

// Step 1: the code hook asks for and checks the code, the flow keeps the address.
export function EmailStep({
  flow,
  restarted,
  sessionUnavailable,
  redirecting,
  preparing,
}: {
  flow: PasswordResetFlow;
  restarted: boolean;
  sessionUnavailable: boolean;
  redirecting: boolean;
  preparing: boolean;
}) {
  const code = useEmailCode({
    email: flow.email,
    lifetimeSeconds: RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
    request: authApi.sendResetCode,
    verify: authApi.verifyResetCode,
    onVerified: flow.verifyEmail,
  });

  return (
    <PasswordResetEmailStep
      email={flow.email}
      onEmailChange={(value) => {
        flow.changeEmail(value);
        code.editEmail();
      }}
      code={code.state}
      restarted={restarted}
      sessionUnavailable={sessionUnavailable}
      redirecting={redirecting}
      preparing={preparing}
      arrived={flow.hasMoved}
      onRequestCode={code.requestCode}
      onVerifyCode={code.verifyCode}
      onCodeChange={code.changeCode}
      onReenterEmail={code.reenterEmail}
    />
  );
}
