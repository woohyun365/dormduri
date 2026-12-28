'use client';

import { useId, useRef, type FormEvent } from 'react';
import { AccountFrame, AccountMenu } from '@/screens/account';
import { dangerButton, primaryButton, quietButton, secondaryButton } from '@/screens/ui/controls';
import { ButtonBar, LoadStatus, Skeleton } from '@/screens/ui/feedback';
import { Checkbox, FormField, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import {
  CodeNotice,
  EmailCodeForm,
  type EmailCodeFormHandlers,
} from '@/screens/ui/form/EmailCodeForm';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import { FormColumn, formStack, useFocusPageTitle } from '@/screens/ui/frame';
import type { EmailCodeState } from '@/screens/ui/model/emailCode';
import { emailCodeCopy } from '@/screens/ui/model/emailCodeCopy';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { LoadPhase } from '@/screens/ui/model/loadState';
import { QuestionDialog } from '@/screens/ui/overlay';
import { recoveryEmailCopy } from '../model/settingsCopy';
import { ValueSkeleton } from './FormSkeleton';
import { OutcomeCallout } from './OutcomeCallout';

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
      /** The consent was not given; 'deleted' when a change needs it because the address being changed is gone. */
      readonly consentMissing?: boolean | 'deleted';
      /** Asked for each time the missing consent stops the request. */
      readonly focus?: FocusRequest<'consent'> | null;
      /** The address was just deleted. */
      readonly deleted?: boolean;
    }
  | { readonly step: 'code'; readonly code: EmailCodeState; readonly replacing?: boolean }
  | {
      readonly step: 'registered';
      /** Whole, as the login address is: it is the member's own, and a mistyped one must show (Owner 2026-12-20). */
      readonly address: string;
      /** Just kept: a first address, or a new one in place of the old. */
      readonly saved?: 'added' | 'replaced';
      /** The delete question is open. */
      readonly confirmDelete?: boolean;
      readonly deleting?: boolean;
      readonly deleteFailed?: boolean;
      readonly focus?: FocusRequest<'result'> | null;
    };

// The optional recovery address (/settings/recovery-email, Owner 2026-12-16), in the account pages' frame with their menu. Its own consent stands under the
// field with what is kept, why and how long, and the code goes to the typed address so only an
// address the member reads becomes the recovery address. A school address is refused: the school mail is the one that
// may be lost. Once kept, the page shows the whole address with two ways on (Owner 2026-12-20): changing it asks for the
// new address under the old one, without the consent again (same item, purpose and period), sends the code there and
// swaps the two only when the code is right; deleting it asks once in a window, and the page goes back to the empty
// form with a line that it was deleted.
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
  const titleRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest((view.step === 'registered' && view.focus) || null, { result: resultRef });
  // A code being checked may have kept its address already, so the way back waits for the answer.
  const codePending = view.step === 'code' && (view.code.requesting || view.code.verifying);
  return (
    <AccountFrame
      palette={palette}
      back
      menu={<AccountMenu current="recoveryEmail" />}
      titleRef={titleRef}
      unreadCount={unreadCount}
    >
      <FormColumn title={copy.title} titleRef={titleRef}>
        <LoadStatus
          status={view.step === 'load' ? view.phase : 'ready'}
          copy={copy.load}
          onRetry={onRetry}
        >
          <Skeleton className={formStack}>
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
          <div className={formStack}>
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
          <div className={formStack}>
            {view.saved ? (
              <OutcomeCallout
                tone="positive"
                role="status"
                title={view.saved === 'replaced' ? copy.registered.replaced : copy.registered.saved}
              />
            ) : null}
            <AuthValue label={copy.label} value={view.address} />
            {view.deleteFailed ? (
              <FormMessage focusRef={resultRef}>{copy.deleteConfirm.failed}</FormMessage>
            ) : null}
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={onChangeAddress}
                className={`${secondaryButton} w-full`}
              >
                {copy.registered.change}
              </button>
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
                onDismiss={view.deleting ? () => undefined : onCancelDelete}
                actions={
                  <>
                    <button
                      type="button"
                      onClick={view.deleting ? undefined : onCancelDelete}
                      aria-disabled={view.deleting ? 'true' : undefined}
                      className={`${secondaryButton} md:flex-1`}
                    >
                      {copy.deleteConfirm.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={view.deleting ? undefined : onConfirmDelete}
                      aria-disabled={view.deleting ? 'true' : undefined}
                      className={`${dangerButton} md:flex-1`}
                    >
                      {copy.deleteConfirm.confirm}
                    </button>
                    <p role="status" className="sr-only">
                      {view.deleting ? copy.deleteConfirm.deleting : ''}
                    </p>
                  </>
                }
              />
            ) : null}
          </div>
        ) : null}
      </FormColumn>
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
  const consentErrorId = useId();
  useFocusRequest(view.code.focus, { email: emailRef, code: emailRef, notice: noticeRef });
  useFocusRequest(view.focus ?? null, { consent: consentRef });
  const { requesting, requestWaitSeconds } = view.code;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!requesting) onRequestCode();
  };
  return (
    <form
      method="post"
      noValidate
      onSubmit={submit}
      aria-busy={requesting ? 'true' : undefined}
      className={formStack}
    >
      {view.deleted ? <OutcomeCallout tone="positive" role="status" title={copy.deleted} /> : null}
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
        disabled={requesting}
      />
      {view.replacing ? (
        <p className="text-body-sm text-fg-muted">{copy.replace.note}</p>
      ) : (
        <div className="flex flex-col gap-3 rounded-control border border-stroke-subtle bg-layer-default p-4">
          <p className="text-body-sm font-medium">{copy.consent.title}</p>
          <dl className="flex flex-col gap-1 text-body-sm">
            {copy.consent.items.map(([term, detail]) => (
              <div key={term} className="flex gap-3">
                <dt className="w-16 shrink-0 text-fg-muted">{term}</dt>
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
            describedBy={view.consentMissing ? consentErrorId : undefined}
            inputRef={consentRef}
          />
          {view.consentMissing ? (
            <FormMessage id={consentErrorId}>
              {view.consentMissing === 'deleted' ? copy.errors.deleted : copy.errors.consent}
            </FormMessage>
          ) : null}
        </div>
      )}
      <CodeNotice notice={view.code.notice} focusRef={noticeRef} />
      <button
        type="submit"
        aria-disabled={requesting || requestWaitSeconds > 0 ? 'true' : undefined}
        className={`${primaryButton} w-full`}
      >
        <WaitLabel label={copy.request} seconds={requestWaitSeconds} />
      </button>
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
          className={`${secondaryButton} w-full`}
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
