'use client';

import {
  ACCOUNT_DELETION_NOTE_MAX_LENGTH,
  accountDeletionReasonSchema,
  type AccountDeletionReason,
} from '@repo/account-contract';
import { useEffect, useId, useRef, useState } from 'react';
import { tallDangerButton } from '@/screens/ui/controls';
import {
  authRootProps,
  Checkbox,
  ChoiceGroup,
  FormField,
  ResultNote,
  TextAreaField,
  type AuthPalette,
} from '@/screens/ui/form';
import { useFocusAfterResult, useFocusRequest } from '@/screens/ui/form/focus';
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
import { FactRows } from '@/screens/ui/list';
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
  /** What the member writes with the reason OTHER; null while the service takes no note, and then there is no field. */
  note?: string | null;
  submitting: boolean;
  focus: FocusRequest<DeleteAccountFocusTarget> | null;
  onChange: (value: string) => void;
  /** '탈퇴하기' on the page with the box ticked: opens the question once the password is entered. */
  onSubmit: () => void;
  onReasonChange: (reason: AccountDeletionReason | null) => void;
  onNoteChange?: (note: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** The unread notifications the bar's bell shows. */
  unreadCount?: number;
  /** A story's or a test's box, already on. */
  startChecked?: boolean;
  palette?: AuthPalette;
};

// What the service does after leaving, what it is about on the left and what happens to it on the right (Owner 2026-12-28).
const facts = (['identity', 'chats', 'records', 'rejoin'] as const).map((key) => ({
  name: deleteCopy.factNames[key],
  fact: deleteCopy.facts[key],
}));

const reasons = accountDeletionReasonSchema.options.map((value) => ({
  value,
  label: deleteCopy.reason.options[value],
}));

// Leaving the service: what the service does afterwards in its own voice (Owner 2026-12-09), then under a thin line the box
// that says it was read, the password again and the danger button. The button is off until the box is ticked, as on the
// request of a restricted member (screens/safety/components/WithdrawalRequestScreen.tsx, Owner 2026-12-31): no words on the
// screen say why, a screen reader is told, and pressed then it moves the focus to the box. A wrong password says so at the
// field. Everything else the service answered stands right over the button. A member in the current season reads there, one
// line each, why they cannot leave now and when they can; the box, the field and the button are
// off then (Owner 2026-12-09), as they are for an operator's check account (Owner 2026-12-31). The button asks once more in
// a window before anything is sent (Owner 2026-12-26), and there why the member leaves, which they may skip (Owner
// 2026-12-27), with a few words of their own on the last reason (Owner 2026-12-31). The reconsent gate lets this page through (AU-R156), so a member who owes consent can leave instead.
export function DeleteAccountScreen({
  password,
  error,
  result,
  blocked,
  synthetic = false,
  confirming = false,
  reason,
  note = null,
  submitting,
  focus,
  onChange,
  onSubmit,
  onReasonChange,
  onNoteChange = () => undefined,
  onConfirm,
  onCancel,
  unreadCount,
  startChecked = false,
  palette = 'auto',
}: DeleteAccountScreenProps) {
  const copy = deleteCopy;
  const [checked, setChecked] = useState(startChecked);
  const boxRef = useRef<HTMLInputElement>(null);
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
  useFocusAfterResult(result !== null, submitting, submitRef);
  const factsId = useId();
  const reasonId = useId();
  const resultId = useId();
  // Off while the question is open too: the answer is there now, not here.
  const holding = confirming || submitting || (result !== null && result.waitSeconds > 0);
  const refusal = blocked ? copy.seasonBlocked : synthetic ? copy.synthetic : null;
  const off = refusal !== null;

  return (
    <AccountFrame current="delete" title={copy.title} unreadCount={unreadCount} palette={palette}>
      <form
        method="post"
        noValidate
        aria-busy={submitting ? 'true' : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          if (off || confirming || submitting) return;
          if (!checked) boxRef.current?.focus();
          else if (!holding) onSubmit();
        }}
        className="flex flex-col gap-7"
      >
        <section aria-labelledby={factsId}>
          <h2 id={factsId} className="sr-only">
            {copy.factsTitle}
          </h2>
          <FactRows rows={facts} />
        </section>
        <div className="border-t border-stroke-subtle pt-7">
          <div className={accountForm}>
            <Checkbox
              look="plain"
              label={copy.agree}
              checked={checked}
              onChange={setChecked}
              disabled={off || submitting}
              inputRef={boxRef}
            />
            <FormField
              label={copy.passwordLabel}
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={onChange}
              error={error}
              disabled={off || submitting}
              inputRef={passwordRef}
              look="tall"
            />
            {refusal ? (
              <ResultNote
                id={resultId}
                tone="danger"
                focusRef={blocked ? blockedRef : resultRef}
                title={refusal.title}
                detail={refusal.detail}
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
              disabled={off}
              aria-disabled={!off && (holding || !checked) ? 'true' : undefined}
              aria-describedby={!off && !checked ? reasonId : off || result ? resultId : undefined}
              className={tallDangerButton}
            >
              {result?.kind === 'throttled' ? (
                <WaitLabel label={copy.submit} seconds={result.waitSeconds} />
              ) : (
                copy.submit
              )}
            </button>
            {checked ? null : (
              <p id={reasonId} className="sr-only">
                {copy.agreeReason}
              </p>
            )}
          </div>
        </div>
      </form>
      {confirming || submitting ? (
        <DeleteConfirmDialog
          reason={reason}
          note={note}
          submitting={submitting}
          onReasonChange={onReasonChange}
          onNoteChange={onNoteChange}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      ) : null}
    </AccountFrame>
  );
}

// The question before leaving, with why the member leaves over its answers: one of eight, taken back by pressing it
// again, or none. The last one, while the service takes a note, has a field under it, which comes into view with it and
// leaves with it. '취소' takes the focus on opening; Esc and going back answer the same. While the request runs the
// window stays and takes no answer.
function DeleteConfirmDialog({
  reason,
  note,
  submitting,
  onReasonChange,
  onNoteChange,
  onConfirm,
  onCancel,
}: {
  reason: AccountDeletionReason | null;
  note: string | null;
  submitting: boolean;
  onReasonChange: (reason: AccountDeletionReason | null) => void;
  onNoteChange: (note: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const copy = deleteCopy.confirm;
  const noteRef = useRef<HTMLDivElement>(null);
  const asksNote = reason === 'OTHER' && note !== null;
  useEffect(() => {
    if (asksNote) noteRef.current?.scrollIntoView({ block: 'nearest' });
  }, [asksNote]);
  useBackDismiss(submitting ? () => undefined : onCancel);
  return (
    <QuestionDialog
      title={copy.title}
      description={copy.detail}
      cancel={copy.cancel}
      confirm={copy.submit}
      danger
      running={submitting ? deleteCopy.submitting : null}
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <ChoiceGroup
        look="rows"
        label={deleteCopy.reason.label}
        readHint={deleteCopy.reason.clearHint}
        options={reasons}
        value={reason}
        onChange={onReasonChange}
        onClear={() => onReasonChange(null)}
        disabled={submitting}
      />
      {asksNote ? (
        // On a phone on its side it comes up to the top of the list: under the room the list keeps for its faded end, what
        // stands under the field would be out of sight.
        <div ref={noteRef} className="scroll-mb-4 pt-1 pb-2 on-side:-scroll-mt-8">
          <TextAreaField
            short
            labelHidden
            label={deleteCopy.note.label}
            placeholder={deleteCopy.note.placeholder}
            hint={deleteCopy.note.hint}
            count={`${note.length}/${ACCOUNT_DELETION_NOTE_MAX_LENGTH}`}
            maxLength={ACCOUNT_DELETION_NOTE_MAX_LENGTH}
            value={note}
            onChange={onNoteChange}
            disabled={submitting}
          />
        </div>
      ) : null}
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
