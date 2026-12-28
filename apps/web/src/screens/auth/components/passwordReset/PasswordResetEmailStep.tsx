'use client';

import { useEffect, useRef } from 'react';
import { Callout } from '@/screens/ui/form';
import { useArrivalTitle } from '@/screens/ui/form/focus';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { flowMoveCopy } from '../../model/frameCopy';
import { passwordResetEmailCopy } from '../../model/passwordResetCopy';
import { AuthQuestion } from '../AuthQuestion';
import {
  CodeQuestion,
  EmailRequestForm,
  useCodeQuestionSide,
  type EmailCodeHandlers,
} from '../EmailCodeForms';
import { SessionNotice } from '../SessionNotice';
import { PasswordResetStepBar } from './PasswordResetFrame';

export type PasswordResetEmailStepProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** The member is back because the code check no longer counts. */
  restarted: boolean;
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
  redirecting,
  preparing = false,
  arrived = false,
  helpOpen,
  ...handlers
}: PasswordResetEmailStepProps) {
  const copy = passwordResetEmailCopy;
  const titleRef = useArrivalTitle(arrived);
  const restartRef = useRef<HTMLDivElement>(null);
  // Why the member is back takes the focus after the title would, as the title alone would not say it.
  useEffect(() => {
    if (restarted) restartRef.current?.focus({ preventScroll: true });
  }, [restarted]);
  const entering = code.phase === 'code';
  const from = useCodeQuestionSide(entering, arrived);
  if (entering) {
    return (
      <CodeQuestion
        {...handlers}
        code={code}
        from={from}
        step={<PasswordResetStepBar index={1} />}
        locked={redirecting}
        help={{
          accountLine: copy.helpUnregistered,
          links: [{ href: '/signup', label: copy.signup }],
        }}
        helpOpen={helpOpen}
      />
    );
  }
  return (
    <AuthQuestion
      titleRef={titleRef}
      title={copy.title}
      from={from}
      step={<PasswordResetStepBar index={1} />}
      back={{ label: flowMoveCopy.toLogin, href: '/login' }}
    >
      <SessionNotice redirecting={redirecting} />
      <EmailRequestForm
        code={code}
        email={email}
        onEmailChange={onEmailChange}
        onRequestCode={handlers.onRequestCode}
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
    </AuthQuestion>
  );
}
