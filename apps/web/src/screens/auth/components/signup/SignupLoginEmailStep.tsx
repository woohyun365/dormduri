'use client';

import { useId } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { loginEmailCopy } from '../../model/bothEmailsCopy';
import { flowMoveCopy } from '../../model/frameCopy';
import { signupEmailCopy, signupFlowCopy } from '../../model/signupCopy';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import {
  CodeQuestion,
  EmailRequestForm,
  useCodeQuestionSide,
  type EmailCodeHandlers,
} from '../EmailCodeForms';
import { textLink } from '../textLink';
import { SignupStepBar } from './SignupFrame';

export type SignupLoginEmailStepProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The address is verified already: the member came back to this step. */
  verified: boolean;
  onNext: () => void;
  onBack: () => void;
  arrived?: boolean;
  helpOpen?: boolean;
} & EmailCodeHandlers;

// The address in daily use, then the code asked for it, for a member of either way in.
export function SignupLoginEmailStep({
  email,
  onEmailChange,
  code,
  verified,
  onNext,
  onBack,
  arrived = false,
  helpOpen,
  ...handlers
}: SignupLoginEmailStepProps) {
  const copy = loginEmailCopy;
  const hintId = useId();
  const titleRef = useArrivalTitle(arrived);
  const entering = !verified && code.phase === 'code';
  const from = useCodeQuestionSide(entering, arrived);
  const step = <SignupStepBar step="LOGIN_EMAIL" />;
  const back = { label: flowMoveCopy.previous, onClick: onBack };
  if (entering) {
    const { login, reset } = signupEmailCopy.existingAccount;
    return (
      <CodeQuestion
        {...handlers}
        code={code}
        from={from}
        step={step}
        help={{
          accountLine: copy.helpRegistered,
          links: [
            { href: '/login', label: login },
            { href: '/password-reset', label: reset },
          ],
        }}
        helpOpen={helpOpen}
      />
    );
  }
  if (verified) {
    return (
      <AuthQuestion
        titleRef={titleRef}
        title={copy.verifiedTitle}
        from={from}
        step={step}
        back={back}
      >
        <div className={questionStack}>
          <p className="text-title-2 font-bold wrap-anywhere">
            <span className="sr-only">{copy.verifiedEmail}</span> <span>{email}</span>
          </p>
          <button
            type="button"
            onClick={handlers.onReenterEmail}
            className={`${textLink} self-start text-body-sm`}
          >
            {signupEmailCopy.reenter}
          </button>
          <div {...questionAction}>
            <button type="button" onClick={onNext} className={tallPrimaryButton}>
              {signupFlowCopy.next}
            </button>
          </div>
        </div>
      </AuthQuestion>
    );
  }
  return (
    <AuthQuestion titleRef={titleRef} title={copy.title} from={from} step={step} back={back}>
      <EmailRequestForm
        field={{ label: copy.label, placeholder: copy.placeholder, describedBy: hintId }}
        code={code}
        email={email}
        onEmailChange={onEmailChange}
        onRequestCode={handlers.onRequestCode}
        hint={copy.hint}
        hintId={hintId}
      />
    </AuthQuestion>
  );
}
