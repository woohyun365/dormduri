'use client';

import { useRef } from 'react';
import { AUTH_ARRIVAL_PATH } from '@/screens/auth';
import {
  primaryButton,
  secondaryButton,
  tallPrimaryButton,
  tallQuietButton,
  UpLink,
} from '@/screens/ui/controls';
import { LoadStatus } from '@/screens/ui/feedback';
import { Callout, FormMessage, Select, type AuthPalette, type Choice } from '@/screens/ui/form';
import { useFocusRequest } from '@/screens/ui/form/focus';
import { BottomAction, ServicePage } from '@/screens/ui/frame';
import type { FocusRequest } from '@/screens/ui/model/focusRequest';
import { pickerCopy } from '@/screens/ui/model/formCopy';
import { phaseOf, type LoadState } from '@/screens/ui/model/loadState';
import { ActivityBarLinks, crumbs } from '@/screens/ui/nav';
import { QuestionDialog } from '@/screens/ui/overlay';
import type { AcademicEditBlock } from '../model/profileRows';
import { correctionCopy, profileCopy } from '../model/settingsCopy';
import { mePaths } from '../model/settingsPaths';
import { FormSkeleton, StandingValue } from './FormSkeleton';
import { OutcomeCallout } from './OutcomeCallout';

/** The value now as the page words it, and why it cannot change now (null: it can). */
export type CorrectionMember = {
  readonly current: string;
  readonly block: AcademicEditBlock | null;
};

export type CorrectionError = 'same' | 'unavailable';

export type CorrectionSubmit =
  | { readonly status: 'idle' }
  /** The question before the correction is open. */
  | { readonly status: 'confirming' }
  | { readonly status: 'saving' }
  | { readonly status: 'saved' }
  | { readonly status: 'failed' }
  /** The service refused the save for a reason another try does not change (Owner 2026-12-21). */
  | { readonly status: 'blocked'; readonly reason: AcademicEditBlock };

/** What the page puts the focus on: the select that needs another value, or why the save failed. */
export type CorrectionFocusTarget = 'value' | 'result';

// The correction of the college (/me/profile/college) or the birth year (/me/profile/birth-year), in the nickname
// change's frame (Owner 2026-12-28): the value now, large in a drawn select that picks another in its place, the rule, and
// '정정하기', which asks once more before anything changes. '정정하기' is never off (Owner 2026-12-09): pressed with the value
// as it was, the reason shows at the field. A value the member cannot correct shows why under it instead, known from the
// read or from the refused save.
export function CorrectionScreen({
  field,
  member,
  options,
  value,
  error,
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
  field: 'college' | 'birthYear';
  member: LoadState<CorrectionMember>;
  options: readonly Choice<string>[];
  /** The value picked, or the one now while none is. */
  value: string | null;
  error?: CorrectionError;
  submit: CorrectionSubmit;
  focus?: FocusRequest<CorrectionFocusTarget> | null;
  onChange: (value: string) => void;
  /** '정정하기' on the page: opens the question when a new value is picked. */
  onSubmit: () => void;
  onConfirm: () => void;
  onCancel: () => void;
  /** Reads the member again after a read that failed. */
  onRetry?: () => void;
  unreadCount?: number;
  palette?: AuthPalette;
}) {
  const shared = correctionCopy;
  const copy = correctionCopy[field];
  const fieldRef = useRef<HTMLButtonElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useFocusRequest(focus, { value: fieldRef, result: resultRef });
  const saving = submit.status === 'saving';
  const asking = saving || submit.status === 'confirming';
  const block =
    submit.status === 'blocked'
      ? submit.reason
      : member.status === 'ready'
        ? member.value.block
        : null;
  const picked = options.find((option) => option.value === value)?.label ?? '';
  return (
    <ServicePage
      layout="field"
      homeHref={AUTH_ARRIVAL_PATH}
      palette={palette}
      back={[crumbs.me, { href: mePaths.profile, label: shared.back }]}
      barActions={<ActivityBarLinks unreadCount={unreadCount} current="me" />}
      title={copy.title}
    >
      <LoadStatus status={phaseOf(member)} copy={profileCopy.load} onRetry={onRetry}>
        <FormSkeleton rules={[copy.rule]} submit={shared.submit} />
      </LoadStatus>
      {member.status !== 'ready' ? null : submit.status === 'saved' ? (
        <>
          <StandingValue label={copy.current} value={member.value.current} />
          <OutcomeCallout tone="positive" role="status" title={copy.saved} />
          <UpLink href={mePaths.profile} className={`${tallQuietButton} w-full`}>
            {shared.backToProfile}
          </UpLink>
        </>
      ) : block ? (
        <>
          <StandingValue label={copy.current} value={member.value.current} />
          {submit.status === 'blocked' ? (
            <OutcomeCallout tone="caution" role="alert" {...shared.blocked[block]} />
          ) : (
            <Callout tone="caution" {...shared.blocked[block]} />
          )}
        </>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-7"
          onSubmit={(event) => {
            event.preventDefault();
            if (!asking) onSubmit();
          }}
        >
          <div className="flex flex-col gap-3">
            <Select
              look="line"
              labelHidden
              fieldRef={fieldRef}
              label={copy.label}
              placeholder={copy.placeholder}
              unlisted={member.value.current}
              sheetTitle={pickerCopy.title(copy.label)}
              closeLabel={pickerCopy.close}
              error={error ? copy[error] : undefined}
              options={options}
              value={value}
              onChange={onChange}
            />
            <p className="text-body-sm text-fg-muted">{copy.rule}</p>
            {submit.status === 'failed' ? (
              <FormMessage focusRef={resultRef}>{shared.failed}</FormMessage>
            ) : null}
          </div>
          <BottomAction>
            <button type="submit" className={tallPrimaryButton}>
              {shared.submit}
            </button>
          </BottomAction>
        </form>
      )}
      {asking ? (
        <QuestionDialog
          title={copy.confirm.title}
          description={copy.confirm.detail(picked)}
          onDismiss={saving ? () => undefined : onCancel}
          actions={
            <>
              <button
                type="button"
                onClick={saving ? undefined : onCancel}
                aria-disabled={saving ? 'true' : undefined}
                className={`${secondaryButton} md:flex-1`}
              >
                {shared.cancel}
              </button>
              <button
                type="button"
                onClick={saving ? undefined : onConfirm}
                aria-disabled={saving ? 'true' : undefined}
                className={`${primaryButton} md:flex-1`}
              >
                {shared.submit}
              </button>
              <p role="status" className="sr-only">
                {saving ? shared.saving : ''}
              </p>
            </>
          }
        />
      ) : null}
    </ServicePage>
  );
}
