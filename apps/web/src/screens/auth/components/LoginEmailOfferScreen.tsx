'use client';

import { useId } from 'react';
import type { AuthPalette } from '@/screens/ui/form';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { loginEmailCopy } from '../model/bothEmailsCopy';
import { AuthQuestion } from './AuthQuestion';
import { AuthSplitFrame } from './AuthSplitFrame';
import {
  CodeQuestion,
  EmailRequestForm,
  useCodeQuestionSide,
  type EmailCodeHandlers,
} from './EmailCodeForms';

export type LoginEmailOfferScreenProps = {
  email: string;
  onEmailChange: (value: string) => void;
  code: EmailCodeState;
  /** On without an address; the screen does not come again. */
  onLater: () => void;
  palette?: AuthPalette;
} & EmailCodeHandlers;

// Asked once, after the login, of a member who signed up with a school address alone: the address in daily use, then the
// code asked for it. Nothing waits for it, so the way on without it stands right under the button. The code is mailed to any
// address, one of another account too, so the mail help has no line about accounts.
export function LoginEmailOfferScreen({
  email,
  onEmailChange,
  code,
  onLater,
  palette,
  ...handlers
}: LoginEmailOfferScreenProps) {
  const copy = loginEmailCopy;
  const hintId = useId();
  const entering = code.phase === 'code';
  const from = useCodeQuestionSide(entering, false);
  return (
    <AuthSplitFrame palette={palette} bothEmails step={code.phase}>
      {entering ? (
        <CodeQuestion {...handlers} code={code} from={from} help={{ links: [] }} />
      ) : (
        <AuthQuestion title={copy.offer.title} from={from}>
          <EmailRequestForm
            field={{ label: copy.label, placeholder: copy.placeholder, describedBy: hintId }}
            code={code}
            email={email}
            onEmailChange={onEmailChange}
            onRequestCode={handlers.onRequestCode}
            hint={copy.offer.hint}
            hintId={hintId}
            later={
              <button
                type="button"
                onClick={onLater}
                className="-mt-3 min-h-control rounded-panel text-body font-semibold text-fg-muted focus-visible:focus-ring"
              >
                {copy.offer.later}
              </button>
            }
          />
        </AuthQuestion>
      )}
    </AuthSplitFrame>
  );
}
