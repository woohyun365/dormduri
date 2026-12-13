'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useId, useRef } from 'react';
import { inlineLink, primaryButton } from '@/screens/ui/controls';
import {
  Callout,
  FormField,
  FormMessage,
  NewPasswordFields,
  type AuthPalette,
} from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { FormColumn, formStack } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import type { PasswordChangeField } from '../model/passwordChange';
import { passwordChangeCopy, passwordChangeResultCopy } from '../model/passwordChangeCopy';
import { AccountFrame } from './AccountFrame';
import { AccountMenu } from './AccountMenu';

export type PasswordChangeSubmitState = 'idle' | 'pending' | 'changed';
export type PasswordForgotState = 'idle' | 'pending' | 'failed';
export type PasswordChangeFocusTarget =
  PasswordChangeField | 'result' | 'changed' | 'reauthenticate';

export type PasswordChangeScreenProps = {
  /** The account's address, which the new password may not repeat. */
  email: string;
  values: Readonly<Record<PasswordChangeField, string>>;
  errors: Partial<Record<PasswordChangeField, string>>;
  /** A change that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  submit: PasswordChangeSubmitState;
  /** The session behind the change no longer counts: the way on is the login, which comes back here (VP-20). */
  reauthenticate: { readonly loginHref: string } | null;
  forgot: PasswordForgotState;
  focus: FocusRequest<PasswordChangeFocusTarget> | null;
  onChange: (field: PasswordChangeField, value: string) => void;
  onSubmit: () => void;
  onForgot: () => void;
  palette?: AuthPalette;
};

// The password change (frame K, VP-17·VP-18·VP-20·VP-30): the current password, then the new one twice with its rules.
// A wrong current password says so at that field and nothing else happens (no lock, no logout); a refused new password
// says the service's reason at its field. When the session behind the change no longer counts, the message sits right
// above the button that resolves it, which becomes the way to log in again (Owner C-Q23). A member who does not know
// the current password logs out and resets it, from every state (VP-30: the reset is for a member who is not signed
// in). The change ends the other devices' logins, which the success box says.
export function PasswordChangeScreen({
  email,
  values,
  errors,
  result,
  submit,
  reauthenticate,
  forgot,
  focus,
  onChange,
  onSubmit,
  onForgot,
  palette = 'auto',
}: PasswordChangeScreenProps) {
  const copy = passwordChangeCopy;
  const currentRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const changedRef = useRef<HTMLDivElement>(null);
  const reauthRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, {
    currentPassword: currentRef,
    password: passwordRef,
    passwordConfirm: passwordConfirmRef,
    result: resultRef,
    changed: changedRef,
    reauthenticate: reauthRef,
  });
  const resultId = useId();
  const reauthId = useId();
  const pending = submit === 'pending';
  const holding = pending || forgot === 'pending' || (result !== null && result.waitSeconds > 0);

  return (
    <AccountFrame palette={palette} back menu={<AccountMenu current="password" />}>
      <FormColumn
        title={copy.title}
        description={copy.description}
        secondary={<Forgot state={forgot} onForgot={onForgot} />}
      >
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
          {reauthenticate ? (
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
          ) : (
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
      </FormColumn>
    </AccountFrame>
  );
}

// The way for a member who does not know the current password: log out, then the reset (VP-30). It takes no second
// press while logging out but keeps the focus; a logout that failed says so under it.
function Forgot({ state, onForgot }: { state: PasswordForgotState; onForgot: () => void }) {
  const copy = passwordChangeCopy.forgot;
  const pending = state === 'pending';
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body-sm text-fg-muted">
        {copy.before}
        <button
          type="button"
          onClick={pending ? undefined : onForgot}
          aria-disabled={pending ? 'true' : undefined}
          className={`${inlineLink} text-left`}
        >
          {copy.action}
        </button>
      </p>
      {state === 'failed' ? <FormMessage>{copy.failed}</FormMessage> : null}
      <p role="status" className="sr-only">
        {pending ? copy.leaving : ''}
      </p>
    </div>
  );
}
