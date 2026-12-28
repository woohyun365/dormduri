'use client';

import { useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { NewPasswordFields, type NewPasswordField } from '@/screens/ui/form';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { QuestionSide } from '../../model/question';
import { flowMoveCopy } from '../../model/frameCopy';
import { signupCredentialsCopy, signupFlowCopy } from '../../model/signupCopy';
import { AccountNameField } from '../AccountNameField';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupPasswordStepProps = {
  /** The verified address, which the password may not repeat and a password manager files it under. */
  email: string;
  values: Readonly<Record<NewPasswordField, string>>;
  errors: Partial<Record<NewPasswordField, string>>;
  focus: FocusRequest<NewPasswordField> | null;
  onChange: (field: NewPasswordField, value: string) => void;
  onNext: () => void;
  onBack: () => void;
  from?: QuestionSide;
};

// Step 3, the password, typed twice with its rules under it. The button is never off (Owner 2026-12-09): pressed too
// soon, the reason shows at the field with the focus there.
export function SignupPasswordStep({
  email,
  values,
  errors,
  focus,
  onChange,
  onNext,
  onBack,
  from = null,
}: SignupPasswordStepProps) {
  const copy = signupCredentialsCopy;
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const titleRef = useArrivalTitle(from !== null, passwordRef);
  useFocusRequest(focus, { password: passwordRef, passwordConfirm: passwordConfirmRef });

  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.passwordTitle}
      from={from}
      step={<SignupStepBar step="ACCOUNT_CREDENTIALS" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onNext();
        }}
        className={questionStack}
      >
        <AccountNameField email={email} />
        <NewPasswordFields
          look="line"
          labelsHidden
          copy={copy.password}
          email={email}
          values={values}
          errors={errors}
          onChange={onChange}
          passwordRef={passwordRef}
          passwordConfirmRef={passwordConfirmRef}
        />
        <div {...questionAction}>
          <button type="submit" className={tallPrimaryButton}>
            {signupFlowCopy.next}
          </button>
        </div>
      </form>
    </AuthQuestion>
  );
}
