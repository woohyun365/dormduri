import { useState, type FormEvent } from 'react';
import type {
  BackofficeUserSanctionsResponse,
  MemberMeasure,
  NewMeasure,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField, TextAreaField } from '@/ui/fields';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import type { ResultMessage } from '@/ui/result-message';
import {
  REASON_LABELS,
  SANCTION_LABELS,
  type ReportReason,
  type SuggestedSteps,
} from './measure-labels';
import { chosenStep, EMPTY_STEP, MeasureFields, type StepDraft } from './MeasureFields';

/** The refusal sits under a form longer than the drawer, so it takes the view and the focus. */
function showFailure(notice: HTMLDivElement | null) {
  notice?.focus({ preventScroll: true });
  notice?.scrollIntoView({ block: 'center' });
}

/**
 * A measure without a report, or another measure in the place of one (incident-enforcement.md IE-R6, IE-R7). A suspension
 * that replaces a suspension or a ban runs from the first one's start.
 */
export function NewMeasureDrawer({
  replaced,
  suggested,
  participation,
  pending,
  failure,
  onSubmit,
  onClose,
}: {
  readonly replaced: Extract<MemberMeasure, { record: 'SANCTION' }> | null;
  readonly suggested: SuggestedSteps;
  readonly participation: BackofficeUserSanctionsResponse['participation'];
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  readonly onSubmit: (measure: NewMeasure, note: string) => void;
  readonly onClose: () => void;
}) {
  const [step, setStep] = useState<StepDraft>(EMPTY_STEP);
  const [reason, setReason] = useState<ReportReason | ''>(replaced?.reason ?? '');
  const [note, setNote] = useState('');
  const chosen = chosenStep(step, suggested);
  const stopped = replaced?.kind === 'SUSPENSION' || replaced?.kind === 'PERMANENT_BAN';
  const title = replaced ? `${SANCTION_LABELS[replaced.kind]} 바꾸기` : '신고 없이 조치하기';

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chosen || reason === '') return;
    if (chosen.kind !== 'CONTENT_RESTRICTION') return onSubmit({ ...chosen, reason }, note.trim());
    if (participation) {
      onSubmit({ ...chosen, reason, participantId: participation.participantId }, note.trim());
    }
  }
  return (
    <Overlay
      id="new-measure"
      title={title}
      description={
        replaced
          ? '지금 조치를 끝내고 새 조치를 둡니다. 회원에게 새 조치의 알림이 갑니다.'
          : '신고가 없어도 운영자가 확인한 근거가 있으면 조치할 수 있습니다. 회원에게는 조치와 사유 분류만 알립니다.'
      }
      busy={pending}
      onClose={onClose}
      footer={
        <Button
          type="submit"
          form="new-measure-form"
          tone="danger-solid"
          disabled={pending || !chosen || reason === '' || note.trim() === ''}
        >
          {pending ? '처리하는 중' : replaced ? '조치 바꾸기' : '조치하기'}
        </Button>
      }
    >
      <form
        id="new-measure-form"
        aria-label={title}
        className="flex flex-col gap-4"
        onSubmit={submit}
      >
        <SelectField
          id="new-measure-reason"
          label="사유 분류"
          required
          disabled={pending}
          value={reason}
          onChange={(event) => setReason(event.target.value as ReportReason)}
        >
          <option value="" disabled>
            사유를 고르세요
          </option>
          {Object.entries(REASON_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <MeasureFields
          id="new-measure"
          draft={step}
          suggested={suggested}
          canRestrictContent={participation !== null}
          disabled={pending}
          onChange={setStep}
        />
        {stopped && step.kind === 'SUSPENSION' ? (
          <p className="text-caption text-fg-description">
            정지 기간은 처음 정지한 때부터 셉니다. 그 끝이 이미 지났으면 바꿀 수 없으니 취소하세요.
          </p>
        ) : null}
        <TextAreaField
          id="new-measure-note"
          label={replaced ? '바꾸는 이유(필수)' : '근거(필수)'}
          hint={
            replaced
              ? '회원에게 보이지 않습니다. 회원의 개인정보는 쓰지 마세요.'
              : '무엇을 어떻게 확인했는지 적으세요. 회원에게 보이지 않습니다. 회원의 개인정보는 쓰지 마세요.'
          }
          required
          disabled={pending}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        <p className="text-caption text-fg-description">
          이용 정지와 영구 정지, 조치를 바꾸는 일은 passkey로 다시 확인합니다.
        </p>
      </form>
      {failure ? (
        <Notice tone={failure.tone} role={failure.role} focusRef={showFailure}>
          {failure.text}
        </Notice>
      ) : null}
    </Overlay>
  );
}
