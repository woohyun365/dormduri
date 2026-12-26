'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useId, useRef, type RefObject } from 'react';
import { inlineLink, primaryButton } from '@/screens/ui/controls';
import {
  Callout,
  FormField,
  FormMessage,
  NewPasswordFields,
  type AuthPalette,
} from '@/screens/ui/form';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import {
  CodeNotice,
  EmailCodeForm,
  submitUnlessLocked,
  type EmailCodeFormHandlers,
} from '@/screens/ui/form/EmailCodeForm';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import type { PasswordChangeField, PasswordChangeMode } from '../model/passwordChange';
import { passwordChangeCopy, passwordChangeResultCopy } from '../model/passwordChangeCopy';
import { AccountFrame } from './AccountFrame';
import { AccountMenu } from './AccountMenu';

export type PasswordChangeSubmitState = 'idle' | 'pending' | 'changed';
export type PasswordChangeFocusTarget =
  PasswordChangeField | 'result' | 'changed' | 'reauthenticate' | 'request' | 'restarted';

/** The email-code change's proof: the code step until the code checks, then the new password. */
export type PasswordChangeEmailStep = {
  /** The account's address as the screen shows it, partly hidden. */
  address: string;
  code: EmailCodeState;
  /** The code checked: the new password is next. */
  verified: boolean;
  /** The proof was gone when the new password was sent: a new code is needed. */
  restarted: boolean;
};

export type PasswordChangeScreenProps = {
  /** The account's address, which the new password may not repeat. */
  email: string;
  mode: PasswordChangeMode;
  emailStep: PasswordChangeEmailStep;
  values: Readonly<Record<PasswordChangeField, string>>;
  errors: Partial<Record<PasswordChangeField, string>>;
  /** A change that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submit: PasswordChangeSubmitState;
  /** The session behind the change no longer counts: the way on is the login, which comes back here. */
  reauthenticate: { readonly loginHref: string } | null;
  focus: FocusRequest<PasswordChangeFocusTarget> | null;
  onChange: (field: PasswordChangeField, value: string) => void;
  onSubmit: () => void;
  /** To the email-code change, for a member who does not know the current password. */
  onUseEmail: () => void;
  /** Back to the change with the current password. */
  onUseCurrent: () => void;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  palette?: AuthPalette;
} & EmailCodeFormHandlers;

// The password change (frame K): the current password, then the new one twice with its rules.
// A wrong current password says so at that field and nothing else happens (no lock, no logout); a refused new password
// says the service's reason at its field. When the session behind the change no longer counts, the message sits right
// above the button that resolves it, which becomes the way to log in again (Owner 2026-12-09). A member who does not
// know the current password proves the change with a code mailed to the account's address instead: the address
// partly hidden, the shared code step, then the new password; a proof that is gone by then starts again at the code.
// Either way the change ends the other devices' logins, which the success box says.
export function PasswordChangeScreen({
  email,
  mode,
  emailStep,
  values,
  errors,
  result,
  submit,
  reauthenticate,
  focus,
  onChange,
  onSubmit,
  onUseEmail,
  onUseCurrent,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  unreadCount,
  palette = 'auto',
}: PasswordChangeScreenProps) {
  const copy = passwordChangeCopy;
  const currentRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const changedRef = useRef<HTMLDivElement>(null);
  const reauthRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<HTMLButtonElement>(null);
  const restartedRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, {
    currentPassword: currentRef,
    password: passwordRef,
    passwordConfirm: passwordConfirmRef,
    result: resultRef,
    changed: changedRef,
    reauthenticate: reauthRef,
    request: requestRef,
    restarted: restartedRef,
  });
  const resultId = useId();
  const reauthId = useId();
  const pending = submit === 'pending';
  const holding = pending || (result !== null && result.waitSeconds > 0);
  const byEmail = mode === 'email';
  const codeStep = byEmail && !emailStep.verified;

  const reauthentication = reauthenticate ? (
    <>
      <FormMessage id={reauthId} focusRef={reauthRef}>
        {copy.reauthenticate}
      </FormMessage>
      <Link
        href={reauthenticate.loginHref as Route}
        aria-describedby={reauthId}
        className={primaryButton}
      >
        {copy.login}
      </Link>
    </>
  ) : null;

  return (
    <AccountFrame
      palette={palette}
      back
      menu={<AccountMenu current="password" />}
      unreadCount={unreadCount}
    >
      <FormColumn
        title={copy.title}
        secondary={
          byEmail ? (
            <SwitchWay
              before={copy.email.back.before}
              action={copy.email.back.action}
              holding={pending}
              onPress={onUseCurrent}
            />
          ) : (
            <SwitchWay
              before={copy.forgot.before}
              action={copy.forgot.action}
              holding={pending}
              onPress={onUseEmail}
            />
          )
        }
      >
        {codeStep ? (
          reauthentication ? (
            <div className={formStack}>{reauthentication}</div>
          ) : (
            <div className={formStack}>
              {emailStep.restarted ? (
                <Callout
                  tone="caution"
                  role="alert"
                  focusRef={restartedRef}
                  title={copy.email.restarted.title}
                  detail={copy.email.restarted.detail}
                />
              ) : null}
              {emailStep.code.phase === 'code' ? (
                <EmailCodeForm
                  code={emailStep.code}
                  addressLabel={copy.email.addressLabel}
                  onRequestCode={onRequestCode}
                  onVerifyCode={onVerifyCode}
                  onCodeChange={onCodeChange}
                />
              ) : (
                <CodeRequest
                  address={emailStep.address}
                  code={emailStep.code}
                  buttonRef={requestRef}
                  onRequestCode={onRequestCode}
                />
              )}
            </div>
          )
        ) : (
          <form
            method="post"
            noValidate
            aria-busy={pending ? 'true' : undefined}
            onSubmit={(event) => {
              event.preventDefault();
              if (!holding && !reauthenticate) onSubmit();
            }}
            className={formStack}
          >
            {submit === 'changed' ? (
              <Callout
                tone="positive"
                role="status"
                focusRef={changedRef}
                title={copy.changed.title}
                detail={copy.changed.detail}
              />
            ) : null}
            {byEmail ? (
              <AuthValue
                label={copy.email.addressLabel}
                value={emailStep.address}
                badge={copy.email.verifiedBadge}
              />
            ) : (
              <FormField
                label={copy.currentLabel}
                type="password"
                name="currentPassword"
                autoComplete="current-password"
                value={values.currentPassword}
                onChange={(value) => onChange('currentPassword', value)}
                error={errors.currentPassword}
                disabled={pending}
                inputRef={currentRef}
              />
            )}
            <NewPasswordFields
              copy={copy}
              email={email}
              values={values}
              errors={errors}
              disabled={pending}
              onChange={onChange}
              passwordRef={passwordRef}
              passwordConfirmRef={passwordConfirmRef}
            />
            {result ? (
              <SubmitResultMessage
                id={resultId}
                result={result}
                copy={passwordChangeResultCopy}
                focusRef={resultRef}
              />
            ) : null}
            {reauthentication ?? (
              <button
                type="submit"
                aria-disabled={holding ? 'true' : undefined}
                aria-describedby={result ? resultId : undefined}
                className={primaryButton}
              >
                {result?.kind === 'throttled' ? (
                  <WaitLabel named label={copy.throttledSubmit} seconds={result.waitSeconds} />
                ) : (
                  copy.submit
                )}
              </button>
            )}
            <p role="status" className="sr-only">
              {pending ? copy.submitting : ''}
            </p>
          </form>
        )}
      </FormColumn>
    </AccountFrame>
  );
}

// The first part of the code step: the account's address is a value, not a field (the service reads it from the
// session), and one button asks for the code.
function CodeRequest({
  address,
  code,
  buttonRef,
  onRequestCode,
}: {
  address: string;
  code: EmailCodeState;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onRequestCode: () => void;
}) {
  const noticeRef = useRef<HTMLDivElement>(null);
  useFocusRequest(code.focus, { email: buttonRef, code: buttonRef, notice: noticeRef });
  const holding = code.requesting || code.requestWaitSeconds > 0;
  return (
    <form
      method="post"
      noValidate
      onSubmit={submitUnlessLocked(onRequestCode, holding)}
      aria-busy={code.requesting ? 'true' : undefined}
      className={formStack}
    >
      <AuthValue label={passwordChangeCopy.email.addressLabel} value={address} />
      <CodeNotice notice={code.notice} focusRef={noticeRef} />
      <button
        ref={buttonRef}
        type="submit"
        aria-disabled={holding ? 'true' : undefined}
        className={primaryButton}
      >
        <WaitLabel label={emailCodeCopy.request} seconds={code.requestWaitSeconds} />
      </button>
      <p role="status" className="sr-only">
        {code.requesting ? emailCodeCopy.requesting : ''}
      </p>
    </form>
  );
}

// The line under the title that switches how the change is proven. It holds while a change runs.
function SwitchWay({
  before,
  action,
  holding,
  onPress,
}: {
  before: string;
  action: string;
  holding: boolean;
  onPress: () => void;
}) {
  return (
    <p className="text-body-sm text-fg-muted">
      {before}
      <button
        type="button"
        onClick={holding ? undefined : onPress}
        aria-disabled={holding ? 'true' : undefined}
        className={`${inlineLink} text-left`}
      >
        {action}
      </button>
    </p>
  );
}
