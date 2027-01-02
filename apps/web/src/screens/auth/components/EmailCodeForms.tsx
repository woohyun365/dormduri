'use client';

import type { Route } from 'next';
import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useId, useRef, useState, type ReactNode } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { FormField } from '@/screens/ui/form';
import {
  CodeNotice,
  submitUnlessLocked,
  type EmailCodeFormHandlers,
} from '@/screens/ui/form/EmailCodeForm';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { codeStepCopy } from '../model/codeStepCopy';
import { flowMoveCopy } from '../model/frameCopy';
import type { QuestionSide } from '../model/question';
import { AuthQuestion, answerNote, questionAction, questionStack } from './AuthQuestion';
import { CodeBoxes } from './CodeBoxes';
import { SessionNotice } from './SessionNotice';
import { textLink } from './textLink';

export type EmailCodeHandlers = EmailCodeFormHandlers & {
  /** Back to typing the address: the one way to change it after a code was asked for. */
  onReenterEmail: () => void;
};

/**
 * The side a question of the address and its code comes in from: the code from the next side, the address again from the
 * one before. What a page opens on stands still.
 */
export function useCodeQuestionSide(entering: boolean, arrived: boolean): QuestionSide {
  const [first] = useState(entering);
  const [moved, setMoved] = useState(false);
  if (entering !== first && !moved) setMoved(true);
  if (entering) return moved || !first ? 'next' : null;
  return moved || first || arrived ? 'back' : null;
}

// What answers the question of the address, at signup, password reset (a school address) and the email finding (a
// recovery address): one large field whose name is the question's.
export function EmailRequestForm({
  code,
  email,
  onEmailChange,
  onRequestCode,
  preparing = false,
  locked = false,
  notice,
  hint,
  hintId,
  later,
  field = { label: emailCodeCopy.emailLabel, placeholder: emailCodeCopy.emailPlaceholder },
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
  /** Another way for a member this question is not for, under the field. */
  hint?: ReactNode;
  /** The hint's id, where the field is described by it. */
  hintId?: string;
  /** The way on without an address, under the button. */
  later?: ReactNode;
  /** The field's words when the address is not the school one (the email finding's recovery address). */
  field?: { label: string; placeholder: string; describedBy?: string };
}) {
  const emailRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useFocusRequest(code.focus, { email: emailRef, code: emailRef, notice: noticeRef });
  const pending = code.requesting || locked;
  useFocusAfterResult(code.notice !== null, pending, submitRef);
  const holding = pending || code.requestWaitSeconds > 0;

  return (
    // POST, so that a submit no script handles never puts the address in the page's own.
    <form
      method="post"
      noValidate
      inert={preparing}
      onSubmit={submitUnlessLocked(onRequestCode, locked)}
      aria-busy={pending ? 'true' : undefined}
      className={questionStack}
    >
      {notice}
      <div className={answerNote}>
        <FormField
          look="line"
          labelHidden
          label={field.label}
          describedBy={field.describedBy}
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          placeholder={field.placeholder}
          value={email}
          onChange={onEmailChange}
          error={code.emailError || undefined}
          disabled={pending}
          inputRef={emailRef}
        />
        {hint ? (
          <p id={hintId} className="text-body-sm text-fg-quiet">
            {hint}
          </p>
        ) : null}
      </div>
      <div {...questionAction}>
        <CodeNotice notice={code.notice} focusRef={noticeRef} />
        <button
          ref={submitRef}
          type="submit"
          aria-disabled={holding ? 'true' : undefined}
          className={tallPrimaryButton}
        >
          <WaitLabel label={emailCodeCopy.request} seconds={code.requestWaitSeconds} />
        </button>
        {later}
      </div>
      <p role="status" className="sr-only">
        {code.requesting ? emailCodeCopy.requesting : ''}
      </p>
    </form>
  );
}

/** What the mail help says beyond the shared words: why any address may get no mail, and where to go then. */
export type DeliveryHelpContent = {
  readonly accountLine?: string;
  readonly links: readonly { readonly href: Route; readonly label: string }[];
};

// The question of the code (D-AS2, one question to a screen): the address it was asked for under the title, six large
// boxes, the time the code has left with another code beside it, and the mail help. The sixth digit checks the code
// (Owner 2026-12-29), and the button is there for another try after a failure that was not the code's. The arrow goes
// back to the address, as the help's own way does.
export function CodeQuestion({
  code,
  step,
  from,
  locked = false,
  help,
  helpOpen,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  onReenterEmail,
}: {
  code: EmailCodeState;
  step?: ReactNode;
  from: QuestionSide;
  /** Signed in and on the way to the arrival screen. */
  locked?: boolean;
  help: DeliveryHelpContent;
  /** The mail help drawn open (stories). */
  helpOpen?: boolean;
} & EmailCodeHandlers) {
  const copy = codeStepCopy;
  const id = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  useFocusRequest(code.focus, { email: codeRef, code: codeRef, notice: noticeRef });
  const pending = code.requesting || code.verifying || locked;
  useFocusAfterResult(code.notice !== null, pending, submitRef);
  const resendHolds = pending || code.requestWaitSeconds > 0;
  const verifyHolds = pending || code.exhausted || code.verifyWaitSeconds > 0;
  const waits = code.requestWaitSeconds > 0;

  return (
    <AuthQuestion
      title={copy.title}
      titleId={`${id}-title`}
      from={from}
      step={step}
      back={{ label: flowMoveCopy.previous, onClick: onReenterEmail, disabled: locked }}
      sub={
        <p id={`${id}-address`} className="wrap-anywhere">
          <span className="sr-only">{copy.requestedAddress}</span>{' '}
          <span>{code.requestedEmail}</span>
        </p>
      }
    >
      <SessionNotice redirecting={locked} />
      <form
        method="post"
        noValidate
        onSubmit={submitUnlessLocked(onVerifyCode, locked)}
        aria-busy={pending ? 'true' : undefined}
        className={questionStack}
      >
        <div className="flex flex-col gap-1">
          <CodeBoxes
            id={id}
            label={emailCodeCopy.codeLabel}
            value={code.code}
            onChange={onCodeChange}
            error={code.codeError || (code.expired ? emailCodeCopy.codeExpired : undefined)}
            describedBy={`${id}-title ${id}-address`}
            readOnly={code.verifying}
            disabled={code.exhausted || locked}
            inputRef={codeRef}
          />
          <div className="flex flex-col items-start text-body-sm">
            <div className="flex flex-wrap items-center gap-x-1.5 text-fg-quiet">
              {code.codeSecondsLeft > 0 ? (
                <>
                  <span role="timer" aria-live="off" className="tabular-nums">
                    {copy.left(formatRemainingTime(code.codeSecondsLeft).spoken)}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              ) : null}
              <button
                type="button"
                onClick={resendHolds ? undefined : onRequestCode}
                aria-disabled={resendHolds ? 'true' : undefined}
                aria-describedby={waits ? `${id}-wait` : undefined}
                className="min-h-target-primary font-semibold text-fg-brand focus-visible:focus-ring aria-disabled:text-fg-quiet"
              >
                <WaitLabel label={copy.resend} seconds={code.requestWaitSeconds} />
              </button>
            </div>
            {waits ? (
              <p id={`${id}-wait`} className="sr-only">
                {emailCodeCopy.resendWait(formatRemainingTime(code.requestWaitSeconds).spoken)}
              </p>
            ) : null}
            <DeliveryHelp {...help} onReenterEmail={onReenterEmail} open={helpOpen} />
          </div>
        </div>
        <div {...questionAction}>
          <CodeNotice notice={code.notice} focusRef={noticeRef} />
          <button
            ref={submitRef}
            type="submit"
            aria-disabled={verifyHolds ? 'true' : undefined}
            className={tallPrimaryButton}
          >
            <WaitLabel label={copy.verify} seconds={code.verifyWaitSeconds} />
          </button>
        </div>
        <p role="status" className="sr-only">
          {code.verifying
            ? emailCodeCopy.verifying
            : code.requesting
              ? emailCodeCopy.requesting
              : ''}
        </p>
      </form>
    </AuthQuestion>
  );
}

// What to do when the mail does not come: the spam folder and the address, another code after the wait, and
// why an address may get none with the ways on from there. It says the last one of any address, as the screen does not
// know (AU-R39, AU-R64, AU-R160).
function DeliveryHelp({
  accountLine,
  links,
  onReenterEmail,
  open = false,
}: DeliveryHelpContent & { onReenterEmail: () => void; open?: boolean }) {
  const copy = emailCodeCopy.help;
  return (
    <details open={open} className="group/help w-full md:not-open:-mb-2.5">
      <summary className="inline-flex min-h-target-primary cursor-pointer list-none items-center gap-1 font-semibold text-fg-muted focus-visible:focus-ring">
        {copy.title}
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 text-fg-subtle-large group-open/help:rotate-180"
        />
      </summary>
      <div className="flex flex-col items-start gap-2">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-fg-quiet">
          <li>{copy.spam}</li>
          <li>{copy.resend}</li>
          {accountLine ? <li>{accountLine}</li> : null}
        </ul>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          <button type="button" onClick={onReenterEmail} className={textLink}>
            {copy.reenter}
          </button>
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={textLink}>
              {link.label}
            </Link>
          ))}
        </div>
      </div>
    </details>
  );
}
