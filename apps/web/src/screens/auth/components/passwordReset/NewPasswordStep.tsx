'use client';

import { useId, useRef } from 'react';
import { primaryButton } from '@/screens/ui/controls';
import { NewPasswordFields, type NewPasswordField } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { newPasswordCopy, newPasswordResultCopy } from '../../model/passwordResetCopy';
import { signupEmailCopy } from '../../model/signupCopy';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { PasswordResetStepBar } from './PasswordResetFrame';

export type NewPasswordStepProps = {
  email: string;
  values: Readonly<Record<NewPasswordField, string>>;
  errors: Partial<Record<NewPasswordField, string>>;
  /** A submit that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submitting: boolean;
  focus: FocusRequest<NewPasswordField | 'result'> | null;
  onChange: (field: NewPasswordField, value: string) => void;
  onSubmit: () => void;
  arrived?: boolean;
};

// Step 2: the new password for the verified address. A refused password (the current one, the policy) shows its reason
// at the field with the focus there; a failure of the whole request stands over the button and keeps what was typed.
export function NewPasswordStep({
  email,
  values,
  errors,
  result,
  submitting,
  focus,
  onChange,
  onSubmit,
  arrived = false,
}: NewPasswordStepProps) {
  const copy = newPasswordCopy;
  const titleRef = useArrivalTitle(arrived);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, {
    password: passwordRef,
    passwordConfirm: passwordConfirmRef,
    result: resultRef,
  });
  const resultId = useId();
  const holding = submitting || (result !== null && result.waitSeconds > 0);

  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      description={copy.description}
      step={<PasswordResetStepBar index={2} />}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!holding) onSubmit();
        }}
        aria-busy={submitting ? 'true' : undefined}
        className={formStack}
      >
        <AuthValue
          label={signupEmailCopy.verifiedEmail}
          value={email}
          badge={signupEmailCopy.verifiedBadge}
        />
        <NewPasswordFields
          copy={copy}
          email={email}
          values={values}
          errors={errors}
          disabled={submitting}
          onChange={onChange}
          passwordRef={passwordRef}
          passwordConfirmRef={passwordConfirmRef}
        />
        {result ? (
          <SubmitResultMessage
            id={resultId}
            result={result}
            copy={newPasswordResultCopy}
            focusRef={resultRef}
          />
        ) : null}
        <button
          type="submit"
          aria-disabled={holding ? 'true' : undefined}
          aria-describedby={result ? resultId : undefined}
          className={primaryButton}
        >
          {result?.kind === 'throttled' ? (
            <WaitLabel named label={copy.throttledSubmit} seconds={result.waitSeconds} />
          ) : (
            copy.submit
          )}
        </button>
        <p role="status" className="sr-only">
          {submitting ? copy.submitting : ''}
        </p>
      </form>
    </FormColumn>
  );
}
