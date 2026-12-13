'use client';

import { useCallback, useState } from 'react';
import { AUTH_VERIFICATION_GRANT_TTL_SECONDS } from '@repo/account-contract';

type Step =
  | { readonly id: 'email'; readonly restarted: boolean }
  | { readonly id: 'password'; readonly email: string; readonly verifiedUntil: number }
  | { readonly id: 'complete' };

/**
 * Where the password reset stands. The address is kept from step to step; the code and the new password live in their
 * own step and go with it. The proof of the code check is an HttpOnly cookie the page never sees, so the page keeps
 * only when it ends.
 */
export function usePasswordResetFlow() {
  const [step, setStep] = useState<Step>({ id: 'email', restarted: false });
  const [email, setEmail] = useState('');
  // A step was left at least once, so the shown step is one the member arrived at and its title takes the focus.
  const [hasMoved, setHasMoved] = useState(false);

  const go = useCallback((next: Step) => {
    setHasMoved(true);
    setStep(next);
  }, []);

  return {
    step,
    email,
    hasMoved,
    changeEmail: (value: string) => {
      setEmail(value);
      setStep({ id: 'email', restarted: false });
    },
    verifyEmail: (verified: string) => {
      setEmail(verified);
      go({
        id: 'password',
        email: verified,
        verifiedUntil: Date.now() + AUTH_VERIFICATION_GRANT_TTL_SECONDS * 1000,
      });
    },
    /** The code check no longer counts: the address has to be verified again. */
    restart: useCallback(() => go({ id: 'email', restarted: true }), [go]),
    complete: useCallback(() => go({ id: 'complete' }), [go]),
  };
}

export type PasswordResetFlow = ReturnType<typeof usePasswordResetFlow>;
