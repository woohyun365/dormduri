'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, type FormEvent, type Ref } from 'react';
import { primaryButton } from '@/screens/ui/controls';
import { Callout, FormField, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { FormColumn, formStack } from '@/screens/ui/frame';
import { loginCopy } from '../model/loginCopy';
import type {
  LoginFieldErrors,
  LoginFormValues,
  LoginInvalidField,
  LoginUiErrorState,
} from '../model/loginForm';
import type { LoginRouteStatus } from '../model/loginRouteStatus';
import { formatRemainingTime } from '@/screens/ui/model/remainingTime';
import { Checkbox } from '@/screens/ui/form';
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
  /** The login state could not be confirmed; the form works either way. */
  sessionUnavailable: boolean;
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
};

// The login screen (frame H). The form is never disabled before a try:
// an empty field is checked on submit and focus moves to it. A failed login is one sentence that does not tell
// whether the account exists. The lock puts its time left on the disabled button (Owner 2026-12-09); a
// disabled button is out of the Tab order, so the time is also in the lock message, in words for a screen reader
// ('4분 32초'), and the counting does not repeat the message aloud. Too many requests from one network (429) hold
// the button the same way with their exact time left (Owner 2026-12-12). The password-hash capacity (503) asks to
// try again a little later and rests the button for the service's short wait without a count (Owner
// 2026-12-12). A suspended or banned account (told only after the right password, by an API that makes no restricted
// session) says so with the inquiry address, in the same box as a failed login. A server or network failure keeps what was typed and the button stays
// on for another try. The login state that could not be confirmed is one caution line with no retry (Owner
// 2026-12-09) in the caution box, at the place the changed-password notice shows in the success box (Owner
// 2026-12-12). Under the button only links follow, find password and the help center first and signup last, so that a
// tap that misses the button does not open signup (Owner 2026-12-21). The independent-service notice and the legal
// links sit under the column.
export function LoginScreen({
  preparing = false,
  values,
  fieldErrors,
  uiError,
  routeStatus,
  sessionUnavailable,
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
}: LoginScreenProps) {
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const resultShown = useRef(false);
  const messageId = useId();
  const schoolEmailId = useId();

  useEffect(() => {
    if (invalidSubmitCount <= 0 || !lastInvalidField) return;
    (lastInvalidField === 'email' ? emailRef : passwordRef).current?.focus();
  }, [invalidSubmitCount, lastInvalidField]);

  const pending = submitting || redirecting;

  // The fields and the button are off while a login runs, which drops the focus, so its result takes it. When a
  // lock or a wait ends and its message leaves with the focus, the button takes it.
  useEffect(() => {
    if (uiError) resultRef.current?.focus();
    else if (resultShown.current && !pending && document.activeElement === document.body) {
      submitRef.current?.focus({ preventScroll: true });
    }
    resultShown.current = uiError !== null;
  }, [uiError, pending]);

  const time = formatRemainingTime(waitSeconds);
  const holding = locked || waiting;
  // The button label that carries the time left: the account lock, or the network limit's exact wait.
  const heldLabel = locked
    ? loginCopy.lockedSubmit
    : waiting && uiError?.status === 'throttled'
      ? loginCopy.throttledSubmit
      : null;

  return (
    <AuthSplitFrame notice palette={palette}>
      <FormColumn
        title={loginCopy.title}
        secondary={
          <div className="flex flex-col items-center gap-3 text-body-sm">
            <div className="flex items-center gap-3">
              <Link href="/find-email" className={quietTextLink}>
                {loginCopy.findEmail}
              </Link>
              <span aria-hidden="true" className="h-3 w-px bg-stroke-subtle" />
              <Link href="/password-reset" className={quietTextLink}>
                {loginCopy.findPassword}
              </Link>
              <span aria-hidden="true" className="h-3 w-px bg-stroke-subtle" />
              <Link href="/support" className={quietTextLink}>
                {loginCopy.helpCenter}
              </Link>
            </div>
            <p className="text-fg-muted">
              {loginCopy.noAccount}{' '}
              <Link href="/signup" className={textLink}>
                {loginCopy.signup}
              </Link>
            </p>
          </div>
        }
      >
        {/* POST, so that a submit no script handles never puts the password in the address. */}
        <form
          method="post"
          noValidate
          inert={preparing}
          onSubmit={onSubmit}
          aria-busy={pending ? 'true' : undefined}
          className={formStack}
        >
          {sessionUnavailable ? (
            <Callout tone="caution" role="status" title={loginCopy.sessionUnavailable} />
          ) : null}
          {routeStatus && !uiError ? (
            <Callout
              tone="positive"
              role="status"
              title={routeStatus.title}
              detail={routeStatus.message}
            />
          ) : null}
          <p id={schoolEmailId} className="sr-only">
            {loginCopy.description}
          </p>
          <FormField
            label={loginCopy.emailLabel}
            type="email"
            name="email"
            inputMode="email"
            autoComplete="username"
            placeholder={loginCopy.emailPlaceholder}
            value={values.email}
            onChange={onEmailChange}
            error={fieldErrors.email}
            disabled={pending}
            inputRef={emailRef}
            describedBy={schoolEmailId}
          />
          <FormField
            label={loginCopy.passwordLabel}
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder={loginCopy.passwordPlaceholder}
            value={values.password}
            onChange={onPasswordChange}
            error={fieldErrors.password}
            disabled={pending}
            inputRef={passwordRef}
          />
          <Checkbox
            label={loginCopy.keepSignedIn}
            hint={loginCopy.keepSignedInHint}
            checked={values.rememberMe}
            onChange={onRememberMeChange}
            disabled={pending}
          />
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
            className={primaryButton}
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
          <p role="status" className="sr-only">
            {redirecting ? loginCopy.redirecting : submitting ? loginCopy.submitting : ''}
          </p>
        </form>
      </FormColumn>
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
  if (error.status === 'capacity') {
    return (
      <Callout
        id={id}
        tone="caution"
        role="alert"
        focusRef={focusRef}
        title={error.message}
        detail={loginCopy.retryLater}
      />
    );
  }
  if (error.status === 'restricted') {
    return (
      <FormMessage
        id={id}
        focusRef={focusRef}
        detail={<span className="break-words">{loginCopy.restrictedInquiry}</span>}
      >
        {error.message}
      </FormMessage>
    );
  }
  if (error.status === 'throttled') {
    return (
      <Callout
        id={id}
        tone="caution"
        role="alert"
        focusRef={focusRef}
        title={
          <>
            {error.message}
            {remaining}
          </>
        }
      />
    );
  }
  return (
    <FormMessage id={id} focusRef={focusRef}>
      {error.message}
      {error.status === 'locked' ? remaining : null}
    </FormMessage>
  );
}
