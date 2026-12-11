'use client';

import { TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, type FormEvent } from 'react';
import { primaryButton, secondaryButton } from '@/screens/ui/controls';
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
import { formatRemainingTime } from '../model/remainingTime';
import { AuthCheckbox } from './AuthCheckbox';
import { AuthSplitFrame } from './AuthSplitFrame';
import { textLink } from './textLink';

export type LoginScreenProps = {
  values: LoginFormValues;
  fieldErrors: LoginFieldErrors;
  /** The last submit's result (a failure, a lock, a wait, a server or network failure). */
  uiError: LoginUiErrorState | null;
  /** A notice the login address carries (the password was reset). */
  routeStatus: LoginRouteStatus | null;
  /** The login state could not be confirmed; the form works either way (VL-14). */
  sessionUnavailable: boolean;
  submitting: boolean;
  /** Logged in (or already signed in) and on the way to the arrival screen. */
  redirecting: boolean;
  /** The lock holds the email for `waitSeconds` more (VL-04). */
  locked: boolean;
  /** Too many requests or the password-hash capacity: no new try for `waitSeconds` more (VL-22). */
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

// The login screen (frame H, confirm-screens.md; C-explore r3~r13). The form is never disabled before a try:
// an empty field is checked on submit and focus moves to it. A failed login is one sentence that does not tell
// whether the account exists (VL-02). The lock puts its time left on the disabled button (Owner C-Q23); a
// disabled button is out of the Tab order, so the time is also in the lock message, in words for a screen reader
// ('4분 32초'), and the counting does not repeat the message aloud. A wait from too many requests or the
// password-hash capacity shows when to try again (VL-22). A server or network failure keeps what was typed and
// the button stays on for another try (VL-31). The login state that could not be confirmed is one caution line
// with no retry (Owner C-Q45, C-Q49; VL-14). The independent-service notice and the legal links sit under the
// column.
export function LoginScreen({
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
  const messageId = useId();

  useEffect(() => {
    if (invalidSubmitCount <= 0 || !lastInvalidField) return;
    (lastInvalidField === 'email' ? emailRef : passwordRef).current?.focus();
  }, [invalidSubmitCount, lastInvalidField]);

  const pending = submitting || redirecting;
  const time = formatRemainingTime(waitSeconds);
  const holding = locked || waiting;

  return (
    <AuthSplitFrame notice palette={palette}>
      <FormColumn
        title={loginCopy.title}
        description={loginCopy.description}
        secondary={
          <Link href="/password-reset" className={`${textLink} self-center`}>
            {loginCopy.findPassword}
          </Link>
        }
        invite={
          <div className="flex flex-col items-center gap-2">
            <p className="text-fg-muted">{loginCopy.noAccount}</p>
            <Link href="/signup" className={`${secondaryButton} w-full`}>
              {loginCopy.signup}
            </Link>
          </div>
        }
      >
        <form
          noValidate
          onSubmit={onSubmit}
          aria-busy={pending ? 'true' : undefined}
          className={formStack}
        >
          {sessionUnavailable ? (
            <p role="status" className="flex items-start gap-2 text-body-sm text-fg-caution">
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {loginCopy.sessionUnavailable}
            </p>
          ) : null}
          {routeStatus && !uiError ? (
            <Callout
              tone="info"
              role="status"
              title={routeStatus.title}
              detail={routeStatus.message}
            />
          ) : null}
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
          <AuthCheckbox
            label={loginCopy.keepSignedIn}
            hint={loginCopy.keepSignedInHint}
            checked={values.rememberMe}
            onChange={onRememberMeChange}
            disabled={pending}
          />
          {uiError ? (
            <LoginResult
              id={messageId}
              error={uiError}
              holding={holding}
              spokenTime={time.spoken}
            />
          ) : null}
          <button
            type="submit"
            disabled={pending || holding}
            aria-describedby={holding && uiError ? messageId : undefined}
            className={primaryButton}
          >
            {locked ? (
              <>
                {loginCopy.lockedSubmit} · {loginCopy.remaining}{' '}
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
// button but is not read out again each second (aria-live off); a screen reader finds it in the message.
function LoginResult({
  id,
  error,
  holding,
  spokenTime,
}: {
  id: string;
  error: LoginUiErrorState;
  holding: boolean;
  spokenTime: string;
}) {
  if (error.status === 'throttled' || error.status === 'capacity') {
    return (
      <Callout
        id={id}
        tone="caution"
        role="alert"
        title={error.message}
        detail={
          holding ? <span aria-live="off">{loginCopy.retryAfter(spokenTime)}</span> : undefined
        }
      />
    );
  }
  return (
    <FormMessage id={id}>
      {error.message}
      {error.status === 'locked' && holding ? (
        <span aria-live="off" className="sr-only">
          {' '}
          {loginCopy.remaining} {spokenTime}
        </span>
      ) : null}
    </FormMessage>
  );
}
