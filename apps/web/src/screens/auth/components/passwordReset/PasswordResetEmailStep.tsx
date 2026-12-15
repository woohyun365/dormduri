'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { inlineLink } from '@/screens/ui/controls';
import { Callout } from '@/screens/ui/form';
import { FormColumn } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { passwordResetEmailCopy } from '../../model/passwordResetCopy';
import { EmailCodeForm } from '@/screens/ui/form/EmailCodeForm';
import { DeliveryHelp, EmailRequestForm, type EmailCodeHandlers } from '../EmailCodeForms';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import { SessionNotice } from '../SessionNotice';
import { textLink } from '../textLink';
import { PasswordResetStepBar } from './PasswordResetFrame';

export type PasswordResetEmailStepProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The member is back because the code check no longer counts. */
  restarted: boolean;
  sessionUnavailable: boolean;
  redirecting: boolean;
  preparing?: boolean;
  arrived?: boolean;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
} & EmailCodeHandlers;

// Step 1: the address the account was made with, then the code asked for it. The screen never says a mail was sent or
// whether the address has an account (AU-R64).
export function PasswordResetEmailStep({
  email,
  onEmailChange,
  code,
  restarted,
  sessionUnavailable,
  redirecting,
  preparing = false,
  arrived = false,
  helpOpen,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  onReenterEmail,
}: PasswordResetEmailStepProps) {
  const copy = passwordResetEmailCopy;
  const titleRef = useArrivalTitle(arrived);
  const restartRef = useRef<HTMLDivElement>(null);
  // Why the member is back takes the focus after the title would, as the title alone would not say it.
  useEffect(() => {
    if (restarted) restartRef.current?.focus({ preventScroll: true });
  }, [restarted]);
  const entering = code.phase === 'code';
  return (
    <FormColumn
      titleRef={titleRef}
      title={entering ? copy.codeTitle : copy.title}
      description={entering ? copy.codeDescription : copy.description}
      step={<PasswordResetStepBar index={1} />}
      secondary={
        entering ? (
          <DeliveryHelp
            accountLine={copy.helpUnregistered}
            onReenterEmail={onReenterEmail}
            open={helpOpen}
          />
        ) : (
          <Link href="/login" className={`${textLink} self-center`}>
            {copy.backToLogin}
          </Link>
        )
      }
      invite={
        <p className="text-fg-muted">
          {copy.noAccount}{' '}
          <Link href="/signup" className={inlineLink}>
            {copy.signup}
          </Link>
        </p>
      }
    >
      <SessionNotice unavailable={sessionUnavailable} redirecting={redirecting} />
      {entering ? (
        <EmailCodeForm
          code={code}
          addressLabel={copy.requestedAddress}
          locked={redirecting}
          onRequestCode={onRequestCode}
          onVerifyCode={onVerifyCode}
          onCodeChange={onCodeChange}
        />
      ) : (
        <EmailRequestForm
          code={code}
          email={email}
          onEmailChange={onEmailChange}
          onRequestCode={onRequestCode}
          preparing={preparing}
          locked={redirecting}
          notice={
            restarted ? (
              <Callout
                tone="caution"
                role="alert"
                focusRef={restartRef}
                title={copy.restart.title}
                detail={copy.restart.detail}
              />
            ) : null
          }
        />
      )}
    </FormColumn>
  );
}
