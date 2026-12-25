'use client';

import { ChevronDown } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { primaryButton } from '@/screens/ui/controls';
import { FormField } from '@/screens/ui/form';
import {
  CodeNotice,
  submitUnlessLocked,
  type EmailCodeFormHandlers,
} from '@/screens/ui/form/EmailCodeForm';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { formStack } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import { textLink } from './textLink';

export type EmailCodeHandlers = EmailCodeFormHandlers & {
  /** Back to typing the address: the one way to change it after a code was asked for. */
  onReenterEmail: () => void;
};

// The address form and the mail help that signup, password reset (a school address) and the email finding (a recovery
// address) share. First the address; once a code was asked for, the address is a value and the code is the field (Owner
// 2026-12-09), with the time the code has left under it and the resend button beside it. Only `이메일 다시 입력` in the
// mail help changes the address then.
export function EmailRequestForm({
  code,
  email,
  onEmailChange,
  onRequestCode,
  preparing = false,
  locked = false,
  notice,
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
  /** The field's words when the address is not the school one (the email finding's recovery address). */
  field?: { label: string; placeholder: string; describedBy?: string };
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
      onSubmit={submitUnlessLocked(onRequestCode, locked)}
      aria-busy={pending ? 'true' : undefined}
      className={formStack}
    >
      {notice}
      <FormField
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

// What to do when the mail does not come: the spam folder and the address, another code after the wait, and
// why an address may get none. It says the last one of any address, as the screen does not know (AU-R39, AU-R64,
// AU-R160).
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
