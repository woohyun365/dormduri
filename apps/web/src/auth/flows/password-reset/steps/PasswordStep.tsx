'use client';

import { useState } from 'react';
import { validatePasswordStructure, type ResetPasswordResponse } from '@repo/account-contract';
import { useFocusRequests, useSubmitWait } from '@/auth/hooks';
import { validatePasswordConfirm } from '@/screens/ui/model/passwordConfirm';
import { type SubmitFailure } from '@/screens/auth';
import {
  NewPasswordStep,
  mapPasswordResetFailure,
  type NewPasswordField,
  type PasswordResetFailure,
} from '@/screens/auth/password-reset';

export type ResetPasswordFn = (
  email: string,
  newPassword: string,
) => Promise<ResetPasswordResponse>;

// Step 2: checks the new password and sends it. What was typed lives only here, so it goes when the reset has to start
// again.
export function PasswordStep({
  email,
  verifiedUntil,
  resetPassword,
  onComplete,
  onRestart,
}: {
  email: string;
  /** When the proof of the code check ends (epoch milliseconds). */
  verifiedUntil: number;
  resetPassword: ResetPasswordFn;
  onComplete: () => void;
  onRestart: () => void;
}) {
  const [values, setValues] = useState({ password: '', passwordConfirm: '' });
  const [errors, setErrors] = useState({ password: '', passwordConfirm: '' });
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<SubmitFailure | null>(null);
  const wait = useSubmitWait();
  const { focus, askFocus } = useFocusRequests<NewPasswordField | 'result'>();

  const send = async (): Promise<PasswordResetFailure | null> => {
    try {
      const result = await resetPassword(email, values.password);
      return result.success ? null : mapPasswordResetFailure(result);
    } catch {
      return { kind: 'network' };
    }
  };

  const submit = async () => {
    if (submitting) return;
    const next = {
      password: validatePasswordStructure(values.password, email),
      passwordConfirm: validatePasswordConfirm(values.password, values.passwordConfirm),
    };
    setErrors(next);
    setFailure(null);
    if (next.password || next.passwordConfirm) {
      askFocus(next.password ? 'password' : 'passwordConfirm');
      return;
    }
    if (Date.now() >= verifiedUntil) {
      onRestart();
      return;
    }

    setSubmitting(true);
    const failed = await send();
    setSubmitting(false);
    if (!failed) {
      onComplete();
    } else if (failed.kind === 'restart') {
      onRestart();
    } else if (failed.kind === 'refused') {
      setErrors({ password: failed.newPassword, passwordConfirm: '' });
      askFocus('password');
    } else {
      setFailure(failed);
      wait.start(failed);
      askFocus('result');
    }
  };

  return (
    <NewPasswordStep
      email={email}
      values={values}
      errors={{
        password: errors.password || undefined,
        passwordConfirm: errors.passwordConfirm || undefined,
      }}
      result={wait.resultOf(failure)}
      submitting={submitting}
      focus={focus}
      onChange={(field, value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setErrors((current) => ({ ...current, [field]: '' }));
        setFailure(null);
      }}
      onSubmit={() => void submit()}
      arrived
    />
  );
}
