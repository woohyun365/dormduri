'use client';

import { DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH } from '@repo/account-contract';
import { useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import { primaryButton, secondaryButton, UpLink } from '@/screens/ui/controls';
import { LoadStatus } from '@/screens/ui/feedback';
import { Callout, FormField, FormMessage, type AuthPalette } from '@/screens/ui/form';
import { AuthValue } from '@/screens/ui/form/AuthValue';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { ServicePage } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { QuestionDialog } from '@/screens/ui/overlay';
import type { NicknameLock } from '../model/profileRows';
import { monthDay } from '../model/settingsRows';
import { nicknameCopy, profileCopy } from '../model/settingsCopy';
import { mePaths } from '../model/settingsPaths';
import { FormSkeleton, ValueSkeleton } from './FormSkeleton';
import { OutcomeCallout } from './OutcomeCallout';

/** The nickname now and whether it can change, read before the form is drawn. */
export type NicknameMember = { readonly nickname: string; readonly lock: NicknameLock };

export type NicknameError = Exclude<keyof typeof nicknameCopy.errors, 'failed'>;

/**
 * The nickname check before the change (Owner 2026-12-16). A nickname taken between the check and the change comes back
 * as `rejected` with `taken` and the change question closed.
 */
export type NicknameCheck =
  | { readonly status: 'unchecked' }
  | { readonly status: 'checking' }
  | { readonly status: 'available' }
  /** Typed again after it passed. */
  | { readonly status: 'edited' }
  /** '바꾸기' was pressed before the check passed. */
  | { readonly status: 'required' }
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

// The nickname change (/me/nickname, PM-R14~R21, Owner 2026-12-16): the nickname now, the field with its own check as
// at signup ('중복 확인' beside it, '확인 완료' once it passes, typing again asks for the check again), the 30-day rule,
// and '바꾸기', which asks once more with the new nickname and the 30 days before anything changes: the change cannot be
// undone for 30 days. '바꾸기' is never off (Owner 2026-12-09): pressed before the check, the reason shows at the field.
// A nickname that cannot change now (30 days not passed, a season registration holding it) shows why and when instead
// of the form. A banned word is never repeated back (PM-R19).
export function NicknameScreen({
  member,
  value,
  check,
  submit,
  focus = null,
  onChange,
  onCheck,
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
  onCheck: () => void;
  /** '바꾸기' on the page: opens the question when the check passed, else asks for the check. */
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
  const available = check.status === 'available';
  const checkHolds = checking || available;
  const asking = submit.status === 'confirming' || submit.status === 'saving';
  const saving = submit.status === 'saving';
  const fieldError =
    check.status === 'rejected'
      ? copy.errors[check.error]
      : check.status === 'edited'
        ? copy.edited
        : check.status === 'required'
          ? copy.unchecked
          : undefined;
  const lock = member.status === 'ready' ? member.value.lock : null;
  const locked =
    lock?.kind === 'cooldown'
      ? copy.locked.cooldown(monthDay(lock.until))
      : lock?.kind === 'season'
        ? copy.locked.season
        : null;
  return (
    <ServicePage
      layout="single"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me, { href: mePaths.profile, label: copy.back }]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={copy.title}
    >
      {member.status === 'ready' ? (
        <AuthValue label={copy.current} value={member.value.nickname} />
      ) : member.status === 'loading' ? (
        <ValueSkeleton label={copy.current} />
      ) : null}
      <LoadStatus status={phaseOf(member)} copy={profileCopy.load} onRetry={onRetry}>
        <FormSkeleton label={copy.label} rule={copy.rule} submit={copy.submit} />
      </LoadStatus>
      {member.status !== 'ready' ? null : submit.status === 'saved' ? (
        <>
          <OutcomeCallout
            tone="positive"
            role="status"
            title={copy.saved.title}
            detail={copy.saved.detail(monthDay(submit.nextChange))}
          />
          <UpLink href={mePaths.profile} className={`${secondaryButton} w-full`}>
            {copy.backToProfile}
          </UpLink>
        </>
      ) : locked && submit.status === 'locked' ? (
        <OutcomeCallout tone="caution" role="alert" title={locked.title} detail={locked.detail} />
      ) : locked ? (
        <Callout tone="caution" title={locked.title} detail={locked.detail} />
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!asking) onSubmit();
          }}
        >
          <FormField
            inputRef={fieldRef}
            label={copy.label}
            value={value}
            onChange={onChange}
            name="nickname"
            autoComplete="nickname"
            maxLength={DISPLAY_IDENTITY_NICKNAME_MAX_LENGTH}
            hint={copy.hint}
            error={fieldError}
            done={available ? copy.available : undefined}
            // Enter checks the nickname until it passes, then asks the change question. A Korean syllable still being
            // composed keeps its own Enter.
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || available) return;
              event.preventDefault();
              if (!checking) onCheck();
            }}
            trailing={
              <button
                type="button"
                onClick={checkHolds ? undefined : onCheck}
                aria-disabled={checkHolds ? 'true' : undefined}
                className={secondaryButton}
              >
                {available ? copy.checked : copy.check}
              </button>
            }
          />
          {check.status === 'failed' ? (
            <Callout
              tone="caution"
              role="alert"
              title={copy.checkFailed.title}
              detail={copy.checkFailed.detail}
            />
          ) : null}
          <p className="text-body-sm text-fg-muted">{copy.rule}</p>
          {submit.status === 'failed' ? (
            <FormMessage focusRef={resultRef}>{copy.errors.failed}</FormMessage>
          ) : null}
          <button type="submit" className={primaryButton}>
            {copy.submit}
          </button>
          <p role="status" className="sr-only">
            {checking ? copy.checking : available ? copy.available : ''}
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
                className={`${secondaryButton} md:flex-1`}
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
