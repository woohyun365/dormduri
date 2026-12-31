'use client';

import { useId, useRef, type FormEvent, type Ref } from 'react';
import { secondaryButton, tallPrimaryButton } from '@/screens/ui/controls';
import type { EmailCodeNotice, EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { AuthValue } from './AuthValue';
import { FormField } from './FormField';
import { useFocusAfterResult, useFocusRequest } from './focus';
import { ResultNote } from './ResultNote';
import { WaitLabel } from './WaitLabel';
import { formStack } from '@/screens/ui/frame';

export type EmailCodeFormHandlers = {
  /** Asks for another code once a code was asked for. */
  onRequestCode: () => void;
  onVerifyCode: () => void;
  onCodeChange: (value: string) => void;
};

/** A submit that sends nothing while the form is locked (a signed-in member on the way to the arrival screen). */
export function submitUnlessLocked(action: () => void, locked: boolean) {
  return (event: FormEvent) => {
    event.preventDefault();
    if (!locked) action();
  };
}

// The code step signup, password reset, the email finding, the recovery address and the account's password change share
// (D-AS2): the address the code went to is a value and the code is the field, with the time the code has left under it
// and the resend button beside it.
export function EmailCodeForm({
  code,
  addressLabel,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  locked = false,
}: {
  code: EmailCodeState;
  addressLabel: string;
  locked?: boolean;
} & EmailCodeFormHandlers) {
  const codeRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const waitId = useId();
  useFocusRequest(code.focus, { email: codeRef, code: codeRef, notice: noticeRef });
  const pending = code.requesting || code.verifying || locked;
  useFocusAfterResult(code.notice !== null, pending, submitRef);
  const resendHolds = pending || code.requestWaitSeconds > 0;
  const verifyHolds = pending || code.exhausted || code.verifyWaitSeconds > 0;
  const left = formatRemainingTime(code.codeSecondsLeft);

  return (
    <form
      method="post"
      noValidate
      onSubmit={submitUnlessLocked(onVerifyCode, locked)}
      aria-busy={pending ? 'true' : undefined}
      className={formStack}
    >
      <AuthValue label={addressLabel} value={code.requestedEmail} />
      <FormField
        label={emailCodeCopy.codeLabel}
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder={emailCodeCopy.codePlaceholder}
        value={code.code}
        onChange={onCodeChange}
        error={code.codeError || (code.expired ? emailCodeCopy.codeExpired : undefined)}
        hint={
          code.codeSecondsLeft > 0 ? (
            <span role="timer" aria-live="off">
              {emailCodeCopy.codeLeft}{' '}
              <strong className="font-medium tabular-nums">{left.spoken}</strong>
            </span>
          ) : undefined
        }
        disabled={code.verifying || code.exhausted || locked}
        inputRef={codeRef}
        look="tall"
        trailing={
          <button
            type="button"
            onClick={resendHolds ? undefined : onRequestCode}
            aria-disabled={resendHolds ? 'true' : undefined}
            aria-describedby={code.requestWaitSeconds > 0 ? waitId : undefined}
            className={secondaryButton}
          >
            <WaitLabel label={emailCodeCopy.resend} seconds={code.requestWaitSeconds} />
          </button>
        }
      />
      {code.requestWaitSeconds > 0 ? (
        <p id={waitId} className="sr-only">
          {emailCodeCopy.resendWait(formatRemainingTime(code.requestWaitSeconds).spoken)}
        </p>
      ) : null}
      <CodeNotice notice={code.notice} focusRef={noticeRef} />
      <button
        ref={submitRef}
        type="submit"
        aria-disabled={verifyHolds ? 'true' : undefined}
        className={tallPrimaryButton}
      >
        <WaitLabel label={emailCodeCopy.verify} seconds={code.verifyWaitSeconds} />
      </button>
      <p role="status" className="sr-only">
        {code.verifying ? emailCodeCopy.verifying : code.requesting ? emailCodeCopy.requesting : ''}
      </p>
    </form>
  );
}

const cautions: ReadonlySet<EmailCodeNotice> = new Set([
  'request-wait',
  'request-not-invited',
  'verify-wait',
  'attempts-exhausted',
]);

// The step's result right over the button: a failure in the danger look, a wait or a code that can no longer be used as
// a caution.
export function CodeNotice({
  notice,
  focusRef,
}: {
  notice: EmailCodeNotice | null;
  focusRef: Ref<HTMLDivElement>;
}) {
  if (!notice) return null;
  const { title, detail } = emailCodeCopy.notice[notice];
  return (
    <ResultNote
      tone={cautions.has(notice) ? 'caution' : 'danger'}
      focusRef={focusRef}
      title={title}
      detail={detail}
    />
  );
}
