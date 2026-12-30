'use client';

import { accountDeletionReasonSchema, type AccountDeletionReason } from '@repo/account-contract';
import { useEffect, useId, useRef } from 'react';
import { dangerButton, secondaryAnswer, tallDangerButton } from '@/screens/ui/controls';
import {
  authRootProps,
  Callout,
  ChoiceGroup,
  FormField,
  type AuthPalette,
} from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { SubmitResultMessage } from '@/screens/ui/form/SubmitResultMessage';
import { WaitLabel } from '@/screens/ui/form/WaitLabel';
import {
  DocumentBackground,
  moveInPicture,
  pageTitleText,
  PictureStage,
  pictureStageAction,
  pictureStagePage,
  ServiceBar,
  stagePictureSizes,
} from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { QuestionDialog, useBackDismiss } from '@/screens/ui/overlay';
import { deleteCopy, deleteResultCopy } from '../model/deleteCopy';
import { AccountFrame, accountForm } from './AccountFrame';

export type DeleteAccountFocusTarget = 'password' | 'submit' | 'result' | 'blocked';

export type DeleteAccountScreenProps = {
  password: string;
  error?: string;
  /** A deletion that failed as a whole, with the seconds its wait has left. */
  result: SubmitResult | null;
  /** The member is registered in the current season, which the service answered (409). */
  blocked: boolean;
  /** The account is an operator's check account, which the service refused to delete (403). */
  synthetic?: boolean;
  /** The question before leaving is open; it stays while the request runs. */
  confirming?: boolean;
  /** Why the member leaves, asked with the question; null while none is chosen. */
  reason: AccountDeletionReason | null;
  submitting: boolean;
  focus: FocusRequest<DeleteAccountFocusTarget> | null;
  onChange: (value: string) => void;
  /** '탈퇴하기' on the page: opens the question once the password is entered. */
  onSubmit: () => void;
  onReasonChange: (reason: AccountDeletionReason | null) => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  palette?: AuthPalette;
};

// What the service does after leaving, what it is about on the left and what happens to it on the right (Owner 2026-12-28).
const facts = ['identity', 'chats', 'records', 'rejoin'] as const;

const reasons = accountDeletionReasonSchema.options.map((value) => ({
  value,
  label: deleteCopy.reason.options[value],
}));

// Leaving the service (frame K): what the service does afterwards in its own voice (Owner 2026-12-09), then the
// password again and the danger button. A wrong password says so at the field. A member in the current season is told
// in a box over the facts, one line each, why they cannot leave now and when they can; the field and the button are
// off then (Owner 2026-12-09). The button asks once more in a window before anything is sent (Owner 2026-12-26), and
// there why the member leaves, which they may skip (Owner 2026-12-27). The reconsent gate lets this page through
// (AU-R156), so a member who owes consent can leave instead.
export function DeleteAccountScreen({
  password,
  error,
  result,
  blocked,
  synthetic = false,
  confirming = false,
  reason,
  submitting,
  focus,
  onChange,
  onSubmit,
  onReasonChange,
  onConfirm,
  onCancel,
  unreadCount,
  palette = 'auto',
}: DeleteAccountScreenProps) {
  const copy = deleteCopy;
  const passwordRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const blockedRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, {
    password: passwordRef,
    submit: submitRef,
    result: resultRef,
    blocked: blockedRef,
  });
  const factsId = useId();
  const blockedId = useId();
  const resultId = useId();
  // Off while the question is open too: the answer is there now, not here.
  const holding = confirming || submitting || (result !== null && result.waitSeconds > 0);

  return (
    <AccountFrame current="delete" title={copy.title} unreadCount={unreadCount} palette={palette}>
      <form
        method="post"
        noValidate
        aria-busy={submitting ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (!holding && !blocked) onSubmit();
        }}
        className="flex flex-col gap-7"
      >
        {blocked ? (
          <Callout
            id={blockedId}
            tone="danger"
            role="alert"
            focusRef={blockedRef}
            title={copy.seasonBlocked.title}
            detail={copy.seasonBlocked.detail}
          />
        ) : null}
        <section aria-labelledby={factsId}>
          <h2 id={factsId} className="sr-only">
            {copy.factsTitle}
          </h2>
          <dl className="flex flex-col gap-4.5 text-body break-keep">
            {facts.map((key) => (
              <div key={key} className="flex flex-col gap-1 lg:flex-row lg:gap-6">
                <dt className="font-bold lg:w-47.5 lg:shrink-0">{copy.factNames[key]}</dt>
                <dd className="text-fg-muted">{copy.facts[key]}</dd>
              </div>
            ))}
          </dl>
        </section>
        <div className="border-t border-stroke-subtle pt-7">
          <div className={accountForm}>
            <FormField
              label={copy.passwordLabel}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={onChange}
              error={error}
              disabled={blocked || submitting}
              inputRef={passwordRef}
              look="tall"
            />
            {synthetic ? (
              <Callout
                id={resultId}
                tone="danger"
                role="alert"
                focusRef={resultRef}
                title={copy.synthetic.title}
                detail={copy.synthetic.detail}
              />
            ) : null}
            {result ? (
              <SubmitResultMessage
                id={resultId}
                result={result}
                copy={deleteResultCopy}
                focusRef={resultRef}
              />
            ) : null}
            <button
              ref={submitRef}
              type="submit"
              disabled={blocked}
              aria-disabled={!blocked && holding ? 'true' : undefined}
              aria-describedby={blocked ? blockedId : result || synthetic ? resultId : undefined}
              className={tallDangerButton}
            >
              {result?.kind === 'throttled' ? (
                <WaitLabel label={copy.submit} seconds={result.waitSeconds} />
              ) : (
                copy.submit
              )}
            </button>
          </div>
        </div>
      </form>
      {confirming || submitting ? (
        <DeleteConfirmDialog
          reason={reason}
          submitting={submitting}
          onReasonChange={onReasonChange}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      ) : null}
    </AccountFrame>
  );
}

// The question before leaving, with why the member leaves over its answers: one of eight, taken back by pressing it
// again, or none. '취소' takes the focus on opening; Esc and going back answer the same. While the request runs the
// window stays and takes no answer.
function DeleteConfirmDialog({
  reason,
  submitting,
  onReasonChange,
  onConfirm,
  onCancel,
}: {
  reason: AccountDeletionReason | null;
  submitting: boolean;
  onReasonChange: (reason: AccountDeletionReason | null) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const copy = deleteCopy.confirm;
  const cancel = submitting ? () => undefined : onCancel;
  const cancelRef = useRef<HTMLButtonElement>(null);
  useBackDismiss(cancel);
  return (
    <QuestionDialog
      title={copy.title}
      description={copy.detail}
      onDismiss={cancel}
      initialFocusRef={cancelRef}
      childrenOff={submitting}
      actions={
        <>
          <button
            ref={cancelRef}
            type="button"
            onClick={cancel}
            aria-disabled={submitting ? 'true' : undefined}
            className={`${secondaryAnswer} on-side:min-h-target-primary on-side:flex-1 md:flex-1`}
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            onClick={submitting ? undefined : onConfirm}
            aria-disabled={submitting ? 'true' : undefined}
            className={`${dangerButton} on-side:min-h-target-primary on-side:flex-1 md:flex-1`}
          >
            {copy.submit}
          </button>
          <p role="status" className="sr-only">
            {submitting ? deleteCopy.submitting : ''}
          </p>
        </>
      }
    >
      <ChoiceGroup
        stacked
        label={deleteCopy.reason.label}
        readHint={deleteCopy.reason.clearHint}
        options={reasons}
        value={reason}
        onChange={onReasonChange}
        onClear={() => onReasonChange(null)}
        disabled={submitting}
      />
    </QuestionDialog>
  );
}

// After leaving: the account is gone and the cookies with it, so the account frame and its menu go too. The screen is
// the wide picture under the logo bar, as on the not-found screen (Owner 2026-12-28): the thanks, what the service did and what stays open, and one way on, the landing, which the controller opens with
// a full load so no signed-in state stays in memory. The logo goes the same way: its link would keep that state.
export function DeleteAccountDoneScreen({
  onHome,
  palette = 'auto',
}: {
  onHome: () => void;
  palette?: AuthPalette;
}) {
  const copy = deleteCopy.done;
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titleRef.current?.focus();
  }, []);
  const { className, ...root } = authRootProps(palette, 'plain');
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      <ServiceBar
        homeHref="/"
        onHomeClick={(event) => {
          event.preventDefault();
          onHome();
        }}
      />
      <main className={pictureStagePage}>
        <PictureStage picture={moveInPicture(stagePictureSizes)}>
          <h1
            ref={titleRef}
            tabIndex={-1}
            className={`${pageTitleText} text-balance break-keep focus:outline-none`}
          >
            {copy.title}
          </h1>
          <p className="text-body break-keep">{copy.description}</p>
          <p className="text-body-sm text-fg-quiet break-keep">
            {copy.facts.map((fact) => (
              <span key={fact} className="block">
                {fact}
              </span>
            ))}
          </p>
          <button type="button" onClick={onHome} className={pictureStageAction}>
            {copy.home}
          </button>
        </PictureStage>
      </main>
      <DocumentBackground />
    </div>
  );
}
