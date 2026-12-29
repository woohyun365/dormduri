'use client';

import { RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS } from '@repo/account-contract';
import { useState } from 'react';
import { authApi } from '@/auth/api';
import { sendFoundLoginEmail } from '@/auth/foundLoginEmail';
import { useEmailCode, useHydrated, useRedirectIfAuthenticated } from '@/auth/hooks';
import { FindEmailScreen, findEmailAddressError } from '@/screens/auth/find-email';

// The email finding's controller (/find-email). A signed-in member goes to the arrival screen, as at the login. The
// recovery address, the code and the login address found stay in this page's state: none goes into the page's address, a
// cookie or the browser's storage, so a reload starts again. Only '로그인하기' hands the login address on, in the memory
// of the document, for the login form (foundLoginEmail.ts). The code lives as long as the password reset's (AU-R161).
export default function FindEmailPageClient() {
  const hydrated = useHydrated();
  const { sessionStatus } = useRedirectIfAuthenticated();
  const [email, setEmail] = useState('');
  const [found, setFound] = useState<string | null>(null);
  const code = useEmailCode<string>({
    email,
    checkAddress: findEmailAddressError,
    lifetimeSeconds: RESET_PASSWORD_VERIFICATION_CODE_TTL_SECONDS,
    request: authApi.sendFindEmailCode,
    verify: authApi.verifyFindEmailCode,
    verifyWhenFull: true,
    onVerified: (_address, loginEmail) => setFound(loginEmail ?? null),
  });

  return (
    <FindEmailScreen
      email={email}
      onEmailChange={(value) => {
        setEmail(value);
        code.editEmail();
      }}
      code={code.state}
      found={found}
      onToLogin={() => sendFoundLoginEmail(found ?? '')}
      redirecting={sessionStatus === 'authenticated'}
      preparing={!hydrated}
      onRequestCode={code.requestCode}
      onVerifyCode={code.verifyCode}
      onCodeChange={code.changeCode}
      onReenterEmail={code.reenterEmail}
    />
  );
}
