'use client';

import { useId, useRef, type FormEvent } from 'react';
import { AccountFrame, accountForm } from '@/screens/account';
import { quietButton, tallPrimaryButton, tallQuietButton } from '@/screens/ui/controls';
import { ButtonBar, LoadStatus, Skeleton } from '@/screens/ui/feedback';
import { Checkbox, FormField, ResultNote, type AuthPalette } from '@/screens/ui/form';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import {
  CodeNotice,
  EmailCodeForm,
  type EmailCodeFormHandlers,
} from '@/screens/ui/form/EmailCodeForm';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { TitleFocus, useFocusPageTitle } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { LoadPhase } from '@/screens/ui/model/loadState';
import { QuestionDialog } from '@/screens/ui/overlay';
import { recoveryEmailCopy } from '../model/settingsCopy';
import { ValueSkeleton } from './FormSkeleton';

/** What the page shows: the read that has no answer yet, the address and the consent, the code sent to it, or the address kept. */
export type RecoveryEmailView =
  | { readonly step: 'load'; readonly phase: LoadPhase }
  | {
      readonly step: 'request';
      /** The code request: what is wrong with the address, a wait, or a request that failed. */
      readonly code: EmailCodeState;
      readonly email: string;
      readonly consent: boolean;
      /** The address kept now, when the member is changing it: the consent given stands for the new one. */
      readonly replacing?: string;
      /** The address being changed was deleted elsewhere, so the new one needs the consent of a first one. */
      readonly goneMeanwhile?: boolean;
      /** Asked for when the service wants the consent again. */
      readonly focus?: FocusRequest<'consent'> | null;
      /** The address was just deleted. */
      readonly deleted?: boolean;
    }
  | { readonly step: 'code'; readonly code: EmailCodeState; readonly replacing?: boolean }
  | {
      readonly step: 'registered';
      /** Whole, as the login address is: it is the member's own, and a mistyped one must show (Owner 2026-12-20). */
      readonly address: string;
      /** Just kept. */
      readonly saved?: boolean;
      /** The delete question is open. */
      readonly confirmDelete?: boolean;
      readonly deleting?: boolean;
      readonly deleteFailed?: boolean;
      readonly focus?: FocusRequest<'result'> | null;
    };

// The optional recovery address (/settings/recovery-email, Owner 2026-12-16), in the settings' frame. Its own consent stands under
// the field with what is kept, why and how long, and the code goes to the typed address so only an
// address the member reads becomes the recovery address. A school address is refused: the school mail is the one that
// may be lost. The button of a first address is off until the consent is ticked, and no words on the screen say why (Owner
// 2026-12-31): the reason is for a screen reader, and pressed then the button moves the focus to the box. Once kept, the page shows the whole address with two ways on (Owner 2026-12-20): changing it asks for the
// new address under the old one, without the consent again (same item, purpose and period), sends the code there and
// swaps the two only when the code is right; deleting it asks once in a window, and the page goes back to the empty
// form. That it was kept, changed or deleted is told over the page (done/DoneWatch.tsx).
export function RecoveryEmailScreen({
  view,
  unreadCount,
  palette = 'auto',
  onEmailChange,
  onConsentChange,
  onRequestCode,
  onVerifyCode,
  onCodeChange,
  onReenterEmail,
  onChangeAddress,
  onCancelChange,
  onDelete,
  onConfirmDelete,
  onCancelDelete,
  onRetry,
}: {
  view: RecoveryEmailView;
  unreadCount?: number;
  palette?: AuthPalette;
  onEmailChange: (value: string) => void;
  onConsentChange: (checked: boolean) => void;
  /** Back from the code to the address typed for it. */
  onReenterEmail: () => void;
  onChangeAddress: () => void;
  /** Leaves the change with the address kept as it was. */
  onCancelChange: () => void;
  onDelete: () => void;
  onConfirmDelete: () => void;
  onCancelDelete: () => void;
  /** Reads the kept address again after a read that failed. */
  onRetry?: () => void;
} & EmailCodeFormHandlers) {
  const copy = recoveryEmailCopy;
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest((view.step === 'registered' && view.focus) || null, { result: resultRef });
  // A code being checked may have kept its address already, so the way back waits for the answer.
  const codePending = view.step === 'code' && (view.code.requesting || view.code.verifying);
  return (
    <AccountFrame
      current="recoveryEmail"
      title={copy.title}
      unreadCount={unreadCount}
      palette={palette}
    >
      <LoadStatus
        status={view.step === 'load' ? view.phase : 'ready'}
        copy={copy.load}
        onRetry={onRetry}
      >
        <Skeleton className={accountForm}>
          <ValueSkeleton label={copy.label} />
          <ButtonBar of={copy.registered.change} />
        </Skeleton>
      </LoadStatus>
      {view.step === 'request' ? (
        <RequestStep
          view={view}
          onEmailChange={onEmailChange}
          onConsentChange={onConsentChange}
          onRequestCode={onRequestCode}
          onCancelChange={onCancelChange}
        />
      ) : null}
      {view.step === 'code' ? (
        <div className={accountForm}>
          <EmailCodeForm
            code={view.code}
            addressLabel={copy.codeAddress}
            onRequestCode={onRequestCode}
            onVerifyCode={onVerifyCode}
            onCodeChange={onCodeChange}
          />
          <button
            type="button"
            onClick={codePending ? undefined : onReenterEmail}
            aria-disabled={codePending ? 'true' : undefined}
            className={`${quietButton} w-full justify-center aria-disabled:text-fg-muted`}
          >
            {emailCodeCopy.help.reenter}
          </button>
        </div>
      ) : null}
      {view.step === 'registered' ? (
        <div className={accountForm}>
          {view.saved ? <TitleFocus /> : null}
          <AuthValue label={copy.label} value={view.address} />
          <div className="flex flex-col gap-3">
            <button type="button" onClick={onChangeAddress} className={`${tallQuietButton} w-full`}>
              {copy.registered.change}
            </button>
            {view.deleteFailed ? (
              <ResultNote
                tone="danger"
                focusRef={resultRef}
                title={copy.deleteConfirm.failed.title}
                detail={copy.deleteConfirm.failed.detail}
              />
            ) : null}
            <button
              type="button"
              onClick={onDelete}
              className={`${quietButton} w-full justify-center text-fg-danger`}
            >
              {copy.registered.delete}
            </button>
          </div>
          {view.confirmDelete ? (
            <QuestionDialog
              title={copy.deleteConfirm.title}
              description={copy.deleteConfirm.detail}
              cancel={copy.deleteConfirm.cancel}
              confirm={copy.deleteConfirm.confirm}
              danger
              running={view.deleting ? copy.deleteConfirm.deleting : null}
              onCancel={onCancelDelete}
              onConfirm={onConfirmDelete}
            />
          ) : null}
        </div>
      ) : null}
    </AccountFrame>
  );
}

function RequestStep({
  view,
  onEmailChange,
  onConsentChange,
  onRequestCode,
  onCancelChange,
}: {
  view: Extract<RecoveryEmailView, { step: 'request' }>;
  onEmailChange: (value: string) => void;
  onConsentChange: (checked: boolean) => void;
  onRequestCode: () => void;
  onCancelChange: () => void;
}) {
  const copy = recoveryEmailCopy;
  const focusTitle = useFocusPageTitle();
  const emailRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const goneId = useId();
  const reasonId = useId();
  useFocusRequest(view.code.focus, { email: emailRef, code: emailRef, notice: noticeRef });
  useFocusRequest(view.focus ?? null, { consent: consentRef });
  const { requesting, requestWaitSeconds } = view.code;
  useFocusAfterResult(view.code.notice !== null, requesting, submitRef);
  const consentLeft = !view.replacing && !view.consent;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (requesting) return;
    if (consentLeft) consentRef.current?.focus();
    else onRequestCode();
  };
  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      aria-busy={requesting ? 'true' : undefined}
      className={accountForm}
    >
      {view.deleted ? <TitleFocus /> : null}
      {view.replacing ? <AuthValue label={copy.replace.current} value={view.replacing} /> : null}
      <FormField
        label={view.replacing ? copy.replace.label : copy.label}
        type="email"
        name="recoveryEmail"
        inputMode="email"
        autoComplete="email"
        placeholder={copy.placeholder}
        hint={copy.hint}
        value={view.email}
        onChange={onEmailChange}
        error={view.code.emailError || undefined}
        inputRef={emailRef}
        look="tall"
        disabled={requesting}
      />
      {view.replacing ? (
        <p className="text-body-sm text-fg-quiet">{copy.replace.note}</p>
      ) : (
        <div className="flex flex-col gap-3 border-t border-stroke-subtle pt-5">
          <p className="text-body-sm font-medium">{copy.consent.title}</p>
          <dl className="flex flex-col gap-1 text-body-sm">
            {copy.consent.items.map(([term, detail]) => (
              <div key={term} className="flex gap-3">
                <dt className="w-16 shrink-0 text-fg-quiet">{term}</dt>
                <dd className="break-keep">{detail}</dd>
              </div>
            ))}
          </dl>
          <Checkbox
            label={copy.consent.check}
            hint={copy.consent.hint}
            checked={view.consent}
            onChange={onConsentChange}
            disabled={requesting}
            describedBy={view.goneMeanwhile ? goneId : undefined}
            inputRef={consentRef}
          />
        </div>
      )}
      {view.goneMeanwhile ? (
        <ResultNote
          id={goneId}
          tone="danger"
          title={copy.errors.deleted.title}
          detail={copy.errors.deleted.detail}
        />
      ) : null}
      <CodeNotice notice={view.code.notice} focusRef={noticeRef} />
      <button
        ref={submitRef}
        type="submit"
        aria-disabled={requesting || requestWaitSeconds > 0 || consentLeft ? 'true' : undefined}
        aria-describedby={consentLeft ? reasonId : undefined}
        className={tallPrimaryButton}
      >
        <WaitLabel label={copy.request} seconds={requestWaitSeconds} />
      </button>
      {consentLeft ? (
        <p id={reasonId} className="sr-only">
          {copy.consent.reason}
        </p>
      ) : null}
      {view.replacing ? (
        <button
          type="button"
          onClick={
            requesting
              ? undefined
              : () => {
                  focusTitle();
                  onCancelChange();
                }
          }
          aria-disabled={requesting ? 'true' : undefined}
          className={`${tallQuietButton} w-full`}
        >
          {copy.replace.cancel}
        </button>
      ) : null}
      <p role="status" className="sr-only">
        {requesting ? copy.requesting : ''}
      </p>
    </form>
  );
}
