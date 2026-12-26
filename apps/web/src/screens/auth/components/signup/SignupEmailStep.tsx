'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type Ref } from 'react';
import { inlineLink, primaryButton } from '@/screens/ui/controls';
import { Callout } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { signupEmailCopy, signupFlowCopy } from '../../model/signupCopy';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { EmailCodeForm } from '@/screens/ui/form/EmailCodeForm';
import { DeliveryHelp, EmailRequestForm, type EmailCodeHandlers } from '../EmailCodeForms';
import { useArrivalTitle } from '@/screens/ui/form/focus';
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
  sessionUnavailable: boolean;
  redirecting: boolean;
  preparing?: boolean;
  arrived?: boolean;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
} & EmailCodeHandlers;

// Step 1: the school email. A right code goes straight to the next step; the verified address is stated, with the
// way to another one, only to a member who comes back.
export function SignupEmailStep({
  email,
  onEmailChange,
  code,
  verified,
  onNext,
  returned,
  sessionUnavailable,
  redirecting,
  preparing = false,
  arrived = false,
  helpOpen,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  onReenterEmail,
}: SignupEmailStepProps) {
  const titleRef = useArrivalTitle(arrived);
  const schoolId = useId();
  const returnedRef = useRef<HTMLDivElement>(null);
  // Why the member is back takes the focus after the title would, as the title alone would not say it.
  useEffect(() => {
    if (returned) returnedRef.current?.focus({ preventScroll: true });
  }, [returned]);
  const copy = signupEmailCopy;
  return (
    <FormColumn
      titleRef={titleRef}
      title={copy.title}
      step={<SignupStepBar step="EMAIL_VERIFICATION" />}
      secondary={
        verified ? (
          <button type="button" onClick={onReenterEmail} className={`${textLink} self-center`}>
            {copy.reenter}
          </button>
        ) : code.phase === 'code' ? (
          <DeliveryHelp
            accountLine={copy.helpRegistered}
            onReenterEmail={onReenterEmail}
            open={helpOpen}
          />
        ) : null
      }
      invite={
        <p className="text-fg-muted">
          {copy.existingAccount.before}
          <Link href="/login" className={inlineLink}>
            {copy.existingAccount.login}
          </Link>
          {copy.existingAccount.middle}
          <Link href="/password-reset" className={inlineLink}>
            {copy.existingAccount.reset}
          </Link>
          {copy.existingAccount.after}
        </p>
      }
    >
      <SessionNotice unavailable={sessionUnavailable} redirecting={redirecting} />
      {verified ? (
        <div className={formStack}>
          <AuthValue label={copy.verifiedEmail} value={email} badge={copy.verifiedBadge} />
          <button type="button" onClick={onNext} className={primaryButton}>
            {signupFlowCopy.next}
          </button>
        </div>
      ) : code.phase === 'code' ? (
        <EmailCodeForm
          code={code}
          addressLabel={emailCodeCopy.emailLabel}
          locked={redirecting}
          onRequestCode={onRequestCode}
          onVerifyCode={onVerifyCode}
          onCodeChange={onCodeChange}
        />
      ) : (
        <>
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
            onRequestCode={onRequestCode}
            preparing={preparing}
            locked={redirecting}
            notice={returned ? <ReturnedNotice reason={returned} focusRef={returnedRef} /> : null}
          />
        </>
      )}
    </FormColumn>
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
