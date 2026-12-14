'use client';

import { ChevronDown } from 'lucide-react';
import { useId, useRef, type FormEvent, type ReactNode, type Ref } from 'react';
import { primaryButton, secondaryButton } from '@/screens/ui/controls';
import { Callout, FormField, FormMessage } from '@/screens/ui/form';
import { formStack } from '@/screens/ui/frame';
import type { EmailCodeNotice, EmailCodeState } from '../model/emailCode';
import { emailCodeCopy } from '../model/emailCodeCopy';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { AuthValue } from './AuthValue';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { textLink } from './textLink';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';

export type EmailCodeHandlers = {
  /** Asks for a code for the typed address, or for another one once a code was asked for. */
  onRequestCode: () => void;
  onVerifyCode: () => void;
  onCodeChange: (value: string) => void;
  /** Back to typing the address: the one way to change it after a code was asked for. */
  onReenterEmail: () => void;
};

// A locked form (a signed-in member on the way to the arrival screen) sends nothing.
function submitted(action: () => void, locked: boolean) {
  return (event: FormEvent) => {
    event.preventDefault();
    if (!locked) action();
  };
}

// The school-email forms signup and password reset share. First the address; once a code was asked for, the address is
// a value and the code is the field (Owner 2026-12-09), with the time the code has left under it and the resend
// button beside it. Only `이메일 다시 입력` in the mail help changes the address then.
export function EmailRequestForm({
  code,
  email,
  onEmailChange,
  onRequestCode,
  preparing = false,
  locked = false,
  notice,
}: {
  code: EmailCodeState;
  email: string;
  onEmailChange: (value: string) => void;
  onRequestCode: () => void;
  /** The server's first HTML, before the page's script listens: the form takes no input yet. */
  preparing?: boolean;
  /** Signed in and on the way to the arrival screen. */
  locked?: boolean;
  /** A notice above the field that the step brings (the proof expired, the address has an account). */
  notice?: ReactNode;
}) {
  const emailRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  useFocusRequest(code.focus, { email: emailRef, code: emailRef, notice: noticeRef });
  const pending = code.requesting || locked;
  const holding = pending || code.requestWaitSeconds > 0;

  return (
    // POST, so that a submit no script handles never puts the address in the page's own.
    <form
      method="post"
      noValidate
      inert={preparing}
      onSubmit={submitted(onRequestCode, locked)}
      aria-busy={pending ? 'true' : undefined}
      className={formStack}
    >
      {notice}
      <FormField
        label={emailCodeCopy.emailLabel}
        type="email"
        name="email"
        inputMode="email"
        autoComplete="email"
        placeholder={emailCodeCopy.emailPlaceholder}
        value={email}
        onChange={onEmailChange}
        error={code.emailError || undefined}
        disabled={pending}
        inputRef={emailRef}
      />
      <CodeNotice notice={code.notice} focusRef={noticeRef} />
      <button type="submit" aria-disabled={holding ? 'true' : undefined} className={primaryButton}>
        <WaitLabel label={emailCodeCopy.request} seconds={code.requestWaitSeconds} />
      </button>
      <p role="status" className="sr-only">
        {code.requesting ? emailCodeCopy.requesting : ''}
      </p>
    </form>
  );
}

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
} & Omit<EmailCodeHandlers, 'onReenterEmail'>) {
  const codeRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const waitId = useId();
  useFocusRequest(code.focus, { email: codeRef, code: codeRef, notice: noticeRef });
  const pending = code.requesting || code.verifying || locked;
  const resendHolds = pending || code.requestWaitSeconds > 0;
  const verifyHolds = pending || code.exhausted || code.verifyWaitSeconds > 0;
  const left = formatRemainingTime(code.codeSecondsLeft);

  return (
    <form
      method="post"
      noValidate
      onSubmit={submitted(onVerifyCode, locked)}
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
        type="submit"
        aria-disabled={verifyHolds ? 'true' : undefined}
        className={primaryButton}
      >
        <WaitLabel label={emailCodeCopy.verify} seconds={code.verifyWaitSeconds} />
      </button>
      <p role="status" className="sr-only">
        {code.verifying ? emailCodeCopy.verifying : code.requesting ? emailCodeCopy.requesting : ''}
      </p>
    </form>
  );
}

// The step's result box above the button: a failure in the danger look, a wait or a code that can no longer be used as
// a caution, another code asked for as done.
function CodeNotice({
  notice,
  focusRef,
}: {
  notice: EmailCodeNotice | null;
  focusRef: Ref<HTMLDivElement>;
}) {
  if (!notice) return null;
  const { title, detail } = emailCodeCopy.notice[notice];
  switch (notice) {
    case 'requested-again':
      return (
        <Callout tone="positive" role="status" focusRef={focusRef} title={title} detail={detail} />
      );
    case 'request-wait':
    case 'verify-wait':
    case 'attempts-exhausted':
      return (
        <Callout tone="caution" role="alert" focusRef={focusRef} title={title} detail={detail} />
      );
    default:
      return (
        <FormMessage focusRef={focusRef} detail={detail}>
          {title}
        </FormMessage>
      );
  }
}

// What to do when the mail does not come: the spam folder and the address, another code after the wait, and
// why an address may get none. It says the last one of any address, as the screen does not know (AU-R39, AU-R64).
export function DeliveryHelp({
  accountLine,
  onReenterEmail,
  open = false,
}: {
  accountLine: string;
  onReenterEmail: () => void;
  open?: boolean;
}) {
  const copy = emailCodeCopy.help;
  return (
    <details
      open={open}
      className="group/help rounded-control border border-stroke-subtle px-4 text-body-sm"
    >
      <summary className="flex min-h-target-primary cursor-pointer list-none items-center justify-between gap-4 font-medium focus-visible:focus-ring">
        {copy.title}
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-fg-muted group-open/help:rotate-180"
        />
      </summary>
      <div className="flex flex-col items-start gap-1 pb-3">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-fg-muted">
          <li>{copy.spam}</li>
          <li>{copy.resend}</li>
          <li>{accountLine}</li>
        </ul>
        <button type="button" onClick={onReenterEmail} className={textLink}>
          {copy.reenter}
        </button>
      </div>
    </details>
  );
}
