'use client';

import { useId, useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { NewPasswordFields, type NewPasswordField } from '@/screens/ui/form';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { signupEmailCopy } from '../../model/signupCopy';
import { newPasswordCopy, newPasswordResultCopy } from '../../model/passwordResetCopy';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { useArrivalTitle, useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { AccountNameField } from '../AccountNameField';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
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

// Step 2: the new password for the verified address, which a screen reader and a password manager are told. A refused
// password (the current one, the policy) shows its reason at the field with the focus there; a failure of the whole
// request stands over the button and keeps what was typed.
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
  const passwordRef = useRef<HTMLInputElement>(null);
  const titleRef = useArrivalTitle(arrived, passwordRef);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useFocusRequest(focus, {
    password: passwordRef,
    passwordConfirm: passwordConfirmRef,
    result: resultRef,
  });
  const resultId = useId();
  useFocusAfterResult(result !== null, submitting, submitRef);
  const holding = submitting || (result !== null && result.waitSeconds > 0);

  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      from={arrived ? 'next' : null}
      step={<PasswordResetStepBar index={2} />}
    >
      <div className="sr-only">
        <p>{copy.different}</p>
        <p>
          {signupEmailCopy.verifiedEmail} <span>{email}</span>
        </p>
      </div>
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!holding) onSubmit();
        }}
        aria-busy={submitting ? 'true' : undefined}
        className={questionStack}
      >
        <AccountNameField email={email} />
        <NewPasswordFields
          look="line"
          labelsHidden
          copy={copy}
          email={email}
          values={values}
          errors={errors}
          disabled={submitting}
          onChange={onChange}
          passwordRef={passwordRef}
          passwordConfirmRef={passwordConfirmRef}
        />
        <div {...questionAction}>
          {result ? (
            <SubmitResultMessage
              id={resultId}
              result={result}
              copy={newPasswordResultCopy}
              focusRef={resultRef}
            />
          ) : null}
          <button
            ref={submitRef}
            type="submit"
            aria-disabled={holding ? 'true' : undefined}
            aria-describedby={result ? resultId : undefined}
            className={tallPrimaryButton}
          >
            {result?.kind === 'throttled' ? (
              <WaitLabel named label={copy.throttledSubmit} seconds={result.waitSeconds} />
            ) : (
              copy.submit
            )}
          </button>
        </div>
        <p role="status" className="sr-only">
          {submitting ? copy.submitting : ''}
        </p>
      </form>
    </AuthQuestion>
  );
}
