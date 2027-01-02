'use client';

import { useId, useRef } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { FormField } from '@/screens/ui/form';
import { useArrivalTitle, useFocusRequest } from '@/screens/ui/form/focus';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { signupCodeCopy } from '../../model/bothEmailsCopy';
import { flowMoveCopy } from '../../model/frameCopy';
import type { QuestionSide } from '../../model/question';
import { signupFlowCopy } from '../../model/signupCopy';
import { AuthQuestion, answerNote, questionAction, questionStack } from '../AuthQuestion';
import { SignupStepBar } from './SignupFrame';

export type SignupCodeStepProps = {
  code: string;
  /** No code, or one that cannot be used now. */
  error?: string;
  checking?: boolean;
  /** Asks for the focus on the field after an error. */
  focus: FocusRequest<'code'> | null;
  onChange: (value: string) => void;
  onNext: () => void;
  onBack: () => void;
  from?: QuestionSide;
};

// The signup code in place of a school address. Until it is right no mail is asked for. What is wrong takes the place of
// the line that says where the code is, as it says the same.
export function SignupCodeStep({
  code,
  error,
  checking = false,
  focus,
  onChange,
  onNext,
  onBack,
  from = null,
}: SignupCodeStepProps) {
  const copy = signupCodeCopy;
  const hintId = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  const titleRef = useArrivalTitle(from !== null);
  useFocusRequest(focus, { code: codeRef });
  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      from={from}
      step={<SignupStepBar step="EMAIL_VERIFICATION" />}
      back={{ label: flowMoveCopy.previous, onClick: onBack }}
    >
      <form
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!checking) onNext();
        }}
        aria-busy={checking ? 'true' : undefined}
        className={questionStack}
      >
        <div className={answerNote}>
          <FormField
            look="line"
            labelHidden
            label={copy.label}
            describedBy={error ? undefined : hintId}
            name="signup-code"
            autoComplete="off"
            placeholder={copy.label}
            value={code}
            onChange={onChange}
            error={error}
            inputRef={codeRef}
          />
          {error ? null : (
            <p id={hintId} className="text-body-sm text-fg-quiet">
              {copy.hint}
            </p>
          )}
        </div>
        <div {...questionAction}>
          <button
            type="submit"
            aria-disabled={checking ? 'true' : undefined}
            className={tallPrimaryButton}
          >
            {signupFlowCopy.next}
          </button>
        </div>
        <p role="status" className="sr-only">
          {checking ? copy.checking : ''}
        </p>
      </form>
    </AuthQuestion>
  );
}
