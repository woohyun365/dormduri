'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type Ref } from 'react';
import { inlineLink, tallPrimaryButton } from '@/screens/ui/controls';
import { Callout } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { loginEmailCopy } from '../../model/bothEmailsCopy';
import { signupEmailCopy, signupFlowCopy } from '../../model/signupCopy';
import { flowMoveCopy } from '../../model/frameCopy';
import { AuthQuestion, questionAction, questionStack } from '../AuthQuestion';
import { useBothEmails } from '../bothEmails';
import {
  CodeQuestion,
  EmailRequestForm,
  useCodeQuestionSide,
  type EmailCodeHandlers,
} from '../EmailCodeForms';
import { SessionNotice } from '../SessionNotice';
import { textLink } from '../textLink';
import { SignupStepBar } from './SignupFrame';

/** `not-invited`: the beta allowlist refused the address at the last step (AU-R158). */
export type SignupReturnReason = 'proof-expired' | 'already-registered' | 'not-invited';

export type SignupEmailStepProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The address is verified already: the member came back to this step. */
  verified: boolean;
  onNext: () => void;
  /** Why the member is back at the first step. */
  returned: SignupReturnReason | null;
  redirecting: boolean;
  preparing?: boolean;
  arrived?: boolean;
  /** Back to the question before it, where there is one. */
  onBack?: () => void;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
} & EmailCodeHandlers;

// Step 1: the school email, then the code asked for it. A right code goes straight to the next step; the verified address
// is stated, with the way to another one, only to a member who comes back.
export function SignupEmailStep({
  email,
  onEmailChange,
  code,
  verified,
  onNext,
  returned,
  redirecting,
  preparing = false,
  arrived = false,
  onBack,
  helpOpen,
  ...handlers
}: SignupEmailStepProps) {
  const titleRef = useArrivalTitle(arrived);
  const schoolId = useId();
  const returnedRef = useRef<HTMLDivElement>(null);
  // Why the member is back takes the focus after the title would, as the title alone would not say it.
  useEffect(() => {
    if (returned) returnedRef.current?.focus({ preventScroll: true });
  }, [returned]);
  const copy = signupEmailCopy;
  const bothEmails = useBothEmails();
  const entering = !verified && code.phase === 'code';
  const from = useCodeQuestionSide(entering, arrived);
  const step = <SignupStepBar step="EMAIL_VERIFICATION" />;
  const back = onBack ? { label: flowMoveCopy.previous, onClick: onBack } : null;
  if (verified) {
    return (
      <AuthQuestion
        titleRef={titleRef}
        title={copy.verifiedTitle}
        from={from}
        step={step}
        back={back}
      >
        <SessionNotice redirecting={redirecting} />
        <div className={questionStack}>
          <p className="text-title-2 font-bold wrap-anywhere">
            <span className="sr-only">{copy.verifiedEmail}</span> <span>{email}</span>
          </p>
          <button
            type="button"
            onClick={handlers.onReenterEmail}
            className={`${textLink} self-start text-body-sm`}
          >
            {copy.reenter}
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
  if (entering) {
    return (
      <CodeQuestion
        {...handlers}
        code={code}
        from={from}
        step={step}
        locked={redirecting}
        help={{
          accountLine: bothEmails ? loginEmailCopy.helpRegistered : copy.helpRegistered,
          links: [
            { href: '/login', label: copy.existingAccount.login },
            { href: '/password-reset', label: copy.existingAccount.reset },
          ],
        }}
        helpOpen={helpOpen}
      />
    );
  }
  return (
    <AuthQuestion titleRef={titleRef} title={copy.title} from={from} step={step} back={back}>
      <SessionNotice redirecting={redirecting} />
      <p id={schoolId} className="sr-only">
        {copy.description}
      </p>
      <EmailRequestForm
        field={{
          label: emailCodeCopy.emailLabel,
          placeholder: emailCodeCopy.emailPlaceholder,
          describedBy: schoolId,
        }}
        code={code}
        email={email}
        onEmailChange={onEmailChange}
        onRequestCode={handlers.onRequestCode}
        preparing={preparing}
        locked={redirecting}
        notice={returned ? <ReturnedNotice reason={returned} focusRef={returnedRef} /> : null}
        hint={
          <>
            {copy.existingAccount.before}
            <Link href="/login" className={inlineLink}>
              {copy.existingAccount.login}
            </Link>
          </>
        }
      />
    </AuthQuestion>
  );
}

function ReturnedNotice({
  reason,
  focusRef,
}: {
  reason: SignupReturnReason;
  focusRef: Ref<HTMLDivElement>;
}) {
  const { title, detail } =
    reason === 'already-registered'
      ? signupEmailCopy.registered
      : reason === 'not-invited'
        ? emailCodeCopy.notice['request-not-invited']
        : signupEmailCopy.proofExpired;
  return <Callout tone="caution" role="alert" focusRef={focusRef} title={title} detail={detail} />;
}
