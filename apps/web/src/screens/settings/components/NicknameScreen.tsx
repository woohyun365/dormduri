'use client';

import { DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH } from '@repo/account-contract';
import { useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import {
  primaryButton,
  secondaryAnswer,
  tallPrimaryButton,
  tallQuietButton,
  UpLink,
} from '@/screens/ui/controls';
import { LoadStatus } from '@/screens/ui/feedback';
import { Callout, FormField, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { BottomAction, ServicePage } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { QuestionDialog } from '@/screens/ui/overlay';
import type { NicknameLock } from '../model/profileRows';
import { monthDay } from '../model/settingsRows';
import { nicknameCopy, profileCopy } from '../model/settingsCopy';
import { mePaths } from '../model/settingsPaths';
import { FormSkeleton, StandingValue } from './FormSkeleton';
import { OutcomeCallout } from './OutcomeCallout';

/** The nickname now and whether it can change, read before the form is drawn. */
export type NicknameMember = { readonly nickname: string; readonly lock: NicknameLock };

export type NicknameError = Exclude<keyof typeof nicknameCopy.errors, 'failed'>;

/**
 * The nickname check '바꾸기' runs before its question (Owner 2026-12-28). A nickname taken between the check and the change
 * comes back as `rejected` with `taken` and the change question closed.
 */
export type NicknameCheck =
  | { readonly status: 'unchecked' }
  | { readonly status: 'checking' }
  | { readonly status: 'rejected'; readonly error: NicknameError }
  /** The check could not reach the service. */
  | { readonly status: 'failed' };

export type NicknameSubmit =
  | { readonly status: 'idle' }
  /** The question before the change is open. */
  | { readonly status: 'confirming' }
  | { readonly status: 'saving' }
  | { readonly status: 'saved'; readonly nextChange: string }
  /** The service refused the change because the nickname is held; the member read again says why (`lock`). */
  | { readonly status: 'locked' }
  | { readonly status: 'failed' };

/** What the page puts the focus on: the field a check or the save sent the member back to, or why the save failed. */
export type NicknameFocusTarget = 'nickname' | 'result';

// The nickname change (/me/nickname, PM-R14~R21, Owner 2026-12-28): the nickname now, large in its own field and changed
// there, what it may be and the 30-day rule under it, and '바꾸기', which checks the nickname and then asks once more with
// the 30 days before anything changes: the change cannot be undone for 30 days. '바꾸기' is off only while the
// check runs (Owner 2026-12-29), and what the check refuses shows at the field. A nickname that cannot change now (30 days not passed, a season
// registration holding it) shows why and when under it instead. A banned word is never repeated back (PM-R19).
export function NicknameScreen({
  member,
  value,
  check,
  submit,
  focus = null,
  onChange,
  onSubmit,
  onConfirm,
  onCancel,
  onRetry,
  unreadCount = 0,
  palette = 'auto',
}: {
  member: LoadState<NicknameMember>;
  value: string;
  check: NicknameCheck;
  submit: NicknameSubmit;
  focus?: FocusRequest<NicknameFocusTarget> | null;
  onChange: (value: string) => void;
  /** '바꾸기' on the page: checks the nickname, and opens the question when it passed. */
  onSubmit: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** Reads the member again after a read that failed. */
  onRetry?: () => void;
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  const copy = nicknameCopy;
  const fieldRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { nickname: fieldRef, result: resultRef });
  const checking = check.status === 'checking';
  const asking = submit.status === 'confirming' || submit.status === 'saving';
  const saving = submit.status === 'saving';
  const lock = member.status === 'ready' ? member.value.lock : null;
  const locked =
    lock?.kind === 'cooldown'
      ? copy.locked.cooldown(monthDay(lock.until))
      : lock?.kind === 'season'
        ? copy.locked.season
        : null;
  return (
    <ServicePage
      layout="field"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me, { href: mePaths.profile, label: copy.back }]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={copy.title}
    >
      <LoadStatus status={phaseOf(member)} copy={profileCopy.load} onRetry={onRetry}>
        <FormSkeleton rules={[copy.hint, copy.rule]} submit={copy.submit} />
      </LoadStatus>
      {member.status !== 'ready' ? null : submit.status === 'saved' ? (
        <>
          <StandingValue label={copy.current} value={member.value.nickname} />
          <OutcomeCallout
            tone="positive"
            role="status"
            title={copy.saved.title}
            detail={copy.saved.detail(monthDay(submit.nextChange))}
          />
          <UpLink href={mePaths.profile} className={`${tallQuietButton} w-full`}>
            {copy.backToProfile}
          </UpLink>
        </>
      ) : locked ? (
        <>
          <StandingValue label={copy.current} value={member.value.nickname} />
          {submit.status === 'locked' ? (
            <OutcomeCallout tone="caution" role="alert" {...locked} />
          ) : (
            <Callout tone="caution" {...locked} />
          )}
        </>
      ) : (
        <form
          noValidate
          aria-busy={checking ? 'true' : undefined}
          className="flex flex-col gap-7"
          onSubmit={(event) => {
            event.preventDefault();
            if (!asking && !checking) onSubmit();
          }}
        >
          <div className="flex flex-col gap-3">
            <FormField
              look="line"
              labelHidden
              inputRef={fieldRef}
              label={copy.label}
              value={value}
              onChange={onChange}
              clear={{
                label: copy.clear,
                onClear: () => {
                  onChange('');
                  fieldRef.current?.focus();
                },
              }}
              name="nickname"
              autoComplete="nickname"
              maxLength={DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}
              hint={
                <>
                  <p>{copy.hint}</p>
                  <p>{copy.rule}</p>
                </>
              }
              error={check.status === 'rejected' ? copy.errors[check.error] : undefined}
            />
            {check.status === 'failed' ? (
              <Callout
                tone="caution"
                role="alert"
                title={copy.checkFailed.title}
                detail={copy.checkFailed.detail}
              />
            ) : null}
            {submit.status === 'failed' ? (
              <FormMessage focusRef={resultRef}>{copy.errors.failed}</FormMessage>
            ) : null}
          </div>
          <BottomAction>
            <button
              type="submit"
              aria-disabled={checking ? 'true' : undefined}
              className={tallPrimaryButton}
            >
              {copy.submit}
            </button>
          </BottomAction>
          <p role="status" className="sr-only">
            {checking ? copy.checking : ''}
          </p>
        </form>
      )}
      {asking ? (
        <QuestionDialog
          title={copy.confirm.title}
          description={copy.confirm.detail(value)}
          onDismiss={saving ? () => undefined : onCancel}
          actions={
            <>
              <button
                type="button"
                onClick={saving ? undefined : onCancel}
                aria-disabled={saving ? 'true' : undefined}
                className={`${secondaryAnswer} md:flex-1`}
              >
                {copy.confirm.cancel}
              </button>
              <button
                type="button"
                onClick={saving ? undefined : onConfirm}
                aria-disabled={saving ? 'true' : undefined}
                className={`${primaryButton} md:flex-1`}
              >
                {copy.confirm.confirm}
              </button>
              <p role="status" className="sr-only">
                {saving ? copy.saving : ''}
              </p>
            </>
          }
        />
      ) : null}
    </ServicePage>
  );
}
