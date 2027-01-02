'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type FormEvent, type ReactNode, type Ref } from 'react';
import { tallPrimaryButton } from '@/screens/ui/controls';
import { Checkbox, FormField, ResultNote, type AuthPalette } from '@/screens/ui/form';
import { useFocusAfterResult } from '@/screens/ui/form/focus';
import { bothEmailsLoginCopy } from '../model/bothEmailsCopy';
import { loginCopy } from '../model/loginCopy';
import type {
  LoginFieldErrors,
  LoginFormValues,
  LoginInvalidField,
  LoginUiErrorState,
} from '../model/loginForm';
import type { LoginRouteStatus } from '../model/loginRouteStatus';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { AuthQuestion } from './AuthQuestion';
import { AuthSplitFrame } from './AuthSplitFrame';
import { quietTextLink, textLink } from './textLink';

export type LoginScreenProps = {
  /** The server's first HTML, before the page's script listens: the form takes no input yet. */
  preparing?: boolean;
  values: LoginFormValues;
  fieldErrors: LoginFieldErrors;
  /** The last submit's result (a failure, a lock, a wait, a restricted account, a server or network failure). */
  uiError: LoginUiErrorState | null;
  /** A notice the login address carries (the password was reset). */
  routeStatus: LoginRouteStatus | null;
  submitting: boolean;
  /** Logged in (or already signed in) and on the way to the arrival screen. */
  redirecting: boolean;
  /** The lock holds the email for `waitSeconds` more. */
  locked: boolean;
  /** Too many requests (429) or the password-hash capacity (503): no new try for `waitSeconds` more. */
  waiting: boolean;
  /** The seconds left of the lock or the wait, counting down. */
  waitSeconds: number;
  /** The field a failed check moves focus to, once per failed submit. */
  lastInvalidField: LoginInvalidField | null;
  invalidSubmitCount: number;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onRememberMeChange: (value: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  palette?: AuthPalette;
  /** Either address logs in, the school's or the one in daily use. */
  bothEmails?: boolean;
};

// The login screen (frame H), with both fields on one screen (Owner 2026-12-28). The form is never disabled before a try:
// an empty field is checked on submit and focus moves to it. A failed login is one sentence that does not tell
// whether the account exists. The lock puts its time left on the disabled button (Owner 2026-12-09); a
// disabled button is out of the Tab order, so the time is also in the lock message, in words for a screen reader
// ('4분 32초'), and the counting does not repeat the message aloud. Too many requests from one network (429) hold
// the button the same way with their exact time left (Owner 2026-12-12). The password-hash capacity (503) asks to
// try again a little later and rests the button for the service's short wait without a count (Owner
// 2026-12-12). A suspended or banned account (told only after the right password, by an API that makes no restricted
// session) says so with the inquiry address, in the same place as a failed login. A server or network failure keeps what was typed and the button stays
// on for another try. After a password change what is left to do stands above the form as words, and that it was changed is
// the notice's to say (src/done, Owner 2026-12-29). Under the button only links follow, find password and the help center first and signup last, so that a
// tap that misses the button does not open signup (Owner 2026-12-21). The independent-service notice and the legal
// links sit under the column.
export function LoginScreen({
  preparing = false,
  values,
  fieldErrors,
  uiError,
  routeStatus,
  submitting,
  redirecting,
  locked,
  waiting,
  waitSeconds,
  lastInvalidField,
  invalidSubmitCount,
  onEmailChange,
  onPasswordChange,
  onRememberMeChange,
  onSubmit,
  palette,
  bothEmails = false,
}: LoginScreenProps) {
  const words = bothEmails ? bothEmailsLoginCopy : loginCopy;
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const messageId = useId();
  const schoolEmailId = useId();

  useEffect(() => {
    if (invalidSubmitCount <= 0 || !lastInvalidField) return;
    (lastInvalidField === 'email' ? emailRef : passwordRef).current?.focus();
  }, [invalidSubmitCount, lastInvalidField]);

  const pending = submitting || redirecting;

  // The fields and the button are off while a login runs, which drops the focus, so its result takes it.
  useEffect(() => {
    if (uiError) resultRef.current?.focus();
  }, [uiError, pending]);
  useFocusAfterResult(uiError !== null, pending, submitRef);

  const time = formatRemainingTime(waitSeconds);
  const holding = locked || waiting;
  // The button label that carries the time left: the account lock, or the network limit's exact wait.
  const heldLabel = locked
    ? loginCopy.lockedSubmit
    : waiting && uiError?.status === 'throttled'
      ? loginCopy.throttledSubmit
      : null;

  return (
    <AuthSplitFrame picture palette={palette} bothEmails={bothEmails}>
      <AuthQuestion title={loginCopy.title} room="login">
        <div className="flex flex-col gap-3 max-lg:airy:gap-3.5 lg:airy:gap-5.5">
          {/* POST, so that a submit no script handles never puts the password in the address. */}
          <form
            method="post"
            noValidate
            inert={preparing}
            onSubmit={onSubmit}
            aria-busy={pending ? 'true' : undefined}
            className="flex flex-col"
          >
            <div className="flex flex-col gap-3 max-lg:airy:gap-4.5 lg:airy:gap-5.5">
              {routeStatus && !uiError ? (
                <p className="text-body-sm text-fg-quiet">{routeStatus.message}</p>
              ) : null}
              <p id={schoolEmailId} className="sr-only">
                {words.description}
              </p>
              <FormField
                look="line"
                labelHidden
                label={words.emailLabel}
                type="email"
                name="email"
                inputMode="email"
                autoComplete="username"
                placeholder={words.emailLabel}
                value={values.email}
                onChange={onEmailChange}
                error={fieldErrors.email}
                disabled={pending}
                inputRef={emailRef}
                describedBy={schoolEmailId}
              />
              <FormField
                look="line"
                labelHidden
                label={loginCopy.passwordLabel}
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder={loginCopy.passwordLabel}
                value={values.password}
                onChange={onPasswordChange}
                error={fieldErrors.password}
                disabled={pending}
                inputRef={passwordRef}
              />
            </div>
            <div className="mt-1 lg:airy:mt-3.5">
              <Checkbox
                dense
                label={loginCopy.keepSignedIn}
                hint={loginCopy.keepSignedInHint}
                checked={values.rememberMe}
                onChange={onRememberMeChange}
                disabled={pending}
              />
            </div>
            <div className="mt-1.5 flex flex-col gap-3 max-lg:airy:mt-3 lg:airy:mt-5">
              {uiError ? (
                <LoginResult
                  id={messageId}
                  focusRef={resultRef}
                  error={uiError}
                  holding={holding}
                  spokenTime={time.spoken}
                />
              ) : null}
              <button
                ref={submitRef}
                type="submit"
                disabled={pending || holding}
                aria-describedby={holding && uiError ? messageId : undefined}
                className={tallPrimaryButton}
              >
                {heldLabel ? (
                  <>
                    {heldLabel} · {loginCopy.remaining}{' '}
                    <span aria-hidden="true" className="tabular-nums">
                      {time.visible}
                    </span>
                    <span className="sr-only">{time.spoken}</span>
                  </>
                ) : (
                  loginCopy.submit
                )}
              </button>
            </div>
            <p role="status" className="sr-only">
              {redirecting ? loginCopy.redirecting : submitting ? loginCopy.submitting : ''}
            </p>
          </form>
          <div className="flex flex-col items-center gap-2 text-body-sm max-lg:airy:gap-2.5 lg:airy:gap-3.5">
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
              {bothEmails ? null : (
                <Link href="/find-email" className={quietTextLink}>
                  {loginCopy.findEmail}
                </Link>
              )}
              <Link href="/password-reset" className={quietTextLink}>
                {loginCopy.findPassword}
              </Link>
              <Link href="/support" className={quietTextLink}>
                {loginCopy.helpCenter}
              </Link>
            </div>
            <p className="text-fg-quiet">
              {loginCopy.noAccount}{' '}
              <Link href="/signup" className={textLink}>
                {words.signup}
              </Link>
            </p>
          </div>
        </div>
      </AuthQuestion>
    </AuthSplitFrame>
  );
}

// The result of the last try, read out once when it appears. The time left inside it keeps counting with the
// button but is not read out again each second (aria-live off); a screen reader finds it in the message. The
// capacity wait names no time: it is the service's short queue wait, not a lock.
function LoginResult({
  id,
  focusRef,
  error,
  holding,
  spokenTime,
}: {
  id: string;
  focusRef: Ref<HTMLDivElement>;
  error: LoginUiErrorState;
  holding: boolean;
  spokenTime: string;
}) {
  const remaining = holding ? (
    <span aria-live="off" className="sr-only">
      {' '}
      {loginCopy.remaining} {spokenTime}
    </span>
  ) : null;
  const { title, detail } = said(error);
  return (
    <ResultNote
      id={id}
      tone={error.status === 'capacity' || error.status === 'throttled' ? 'caution' : 'danger'}
      focusRef={focusRef}
      title={
        <>
          {title}
          {error.status === 'locked' || error.status === 'throttled' ? remaining : null}
        </>
      }
      detail={detail}
    />
  );
}

/** What went wrong, and what to do when that is not the same words. */
function said({ status, message }: LoginUiErrorState): { title: string; detail?: ReactNode } {
  switch (status) {
    case 'network-error':
    case 'server-error':
      return { title: loginCopy.failed, detail: message };
    case 'capacity':
      return { title: message, detail: loginCopy.retryLater };
    case 'restricted':
      return {
        title: message,
        detail: <span className="break-words">{loginCopy.restrictedInquiry}</span>,
      };
    default:
      return { title: message };
  }
}
