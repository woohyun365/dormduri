'use client';

import { accountDeletionReasonSchema, type AccountDeletionReason } from '@repo/account-contract';
import { Archive, EyeOff, MessagesSquare, UserRoundPlus } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { dangerButton, primaryButton, secondaryButton } from '@/screens/ui/controls';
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
  FormColumn,
  formStack,
  moveInPicture,
  PictureCard,
  pictureCardPage,
  ServiceBar,
} from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import type { SubmitResult } from '@/screens/ui/model/submitResult';
import { QuestionDialog, useBackDismiss } from '@/screens/ui/overlay';
import { deleteCopy, deleteResultCopy } from '../model/deleteCopy';
import { AccountFrame } from './AccountFrame';
import { AccountMenu } from './AccountMenu';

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

// What the service does after leaving, each its own bordered row with its icon on a brand badge (Owner 2026-12-09).
const facts = [
  { key: 'identity', icon: EyeOff },
  { key: 'chats', icon: MessagesSquare },
  { key: 'records', icon: Archive },
  { key: 'rejoin', icon: UserRoundPlus },
] as const;

// On a laptop's short screen (the range of AccountFrame's own spacing) the rows are closer, so the button stays on the
// first screen in the season too.
const shortScreenRow = 'lg:[@media(min-height:37.5rem)_and_(max-height:49.99rem)]:py-2';
const shortScreenText = 'lg:[@media(min-height:37.5rem)_and_(max-height:49.99rem)]:pt-0';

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
    <AccountFrame
      palette={palette}
      back
      menu={<AccountMenu current="delete" />}
      unreadCount={unreadCount}
    >
      <FormColumn title={copy.title}>
        <form
          method="post"
          noValidate
          aria-busy={submitting ? 'true' : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            if (!holding && !blocked) onSubmit();
          }}
          className={formStack}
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
          <section aria-labelledby={factsId} className="flex flex-col gap-3 text-body-sm">
            <h2 id={factsId} className="font-medium">
              {copy.factsTitle}
            </h2>
            <ul className="flex flex-col gap-2">
              {facts.map(({ key, icon: Icon }) => (
                <li
                  key={key}
                  className={`flex items-start gap-3 rounded-control border border-stroke-subtle bg-layer-default p-3 ${shortScreenRow}`}
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-control bg-brand-weak">
                    <Icon aria-hidden="true" className="size-4 text-fg-brand" />
                  </span>
                  <span className={`pt-1.5 break-keep ${shortScreenText}`}>{copy.facts[key]}</span>
                </li>
              ))}
            </ul>
          </section>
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
            className={dangerButton}
          >
            {result?.kind === 'throttled' ? (
              <WaitLabel label={copy.submit} seconds={result.waitSeconds} />
            ) : (
              copy.submit
            )}
          </button>
        </form>
      </FormColumn>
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
      actions={
        <>
          <button
            ref={cancelRef}
            type="button"
            onClick={cancel}
            aria-disabled={submitting ? 'true' : undefined}
            className={`${secondaryButton} on-side:flex-1 md:flex-1`}
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            onClick={submitting ? undefined : onConfirm}
            aria-disabled={submitting ? 'true' : undefined}
            className={`${dangerButton} on-side:flex-1 md:flex-1`}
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
// the arrival screen's picture card under the logo bar, as the other screens that end a way (arrival, not found):
// the thanks, what the service did and what stays open, and one way on, the landing, which the controller opens with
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
  const { className, ...root } = authRootProps(palette);
  return (
    <div {...root} className={`${className} flex min-h-svh flex-col`}>
      <ServiceBar
        homeHref="/"
        onHomeClick={(event) => {
          event.preventDefault();
          onHome();
        }}
      />
      <main className={pictureCardPage}>
        <PictureCard picture={moveInPicture()}>
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="text-title-1 font-bold text-balance break-keep focus:outline-none"
          >
            {copy.title}
          </h1>
          <p className="text-body text-fg-muted break-keep">{copy.description}</p>
          <p className="text-body-sm text-fg-muted break-keep">
            {copy.facts.map((fact) => (
              <span key={fact} className="block">
                {fact}
              </span>
            ))}
          </p>
          <div className="mt-3 flex w-full max-w-72 flex-col">
            <button type="button" onClick={onHome} className={`${primaryButton} w-full`}>
              {copy.home}
            </button>
          </div>
        </PictureCard>
      </main>
      <DocumentBackground />
    </div>
  );
}
