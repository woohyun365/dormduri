import type { BackofficeUserSanctionsResponse, NewMeasure } from '@repo/shared/backoffice';
import { SelectField } from '@/ui/fields';
import { REASON_LABELS, type ReportReason, type SuggestedSteps } from './measure-labels';
import { chosenStep, EMPTY_STEP, MeasureFields, type StepDraft } from './MeasureFields';

type Participation = BackofficeUserSanctionsResponse['participation'];

/** The category and the step the operator chose so far. */
export type MeasureDraft = { readonly reason: ReportReason | ''; readonly step: StepDraft };

export function emptyMeasure(reason: ReportReason | null | undefined): MeasureDraft {
  return { reason: reason ?? '', step: EMPTY_STEP };
}

/** The measure the API takes, or null while something is missing. */
export function chosenMeasure(
  { reason, step }: MeasureDraft,
  suggested: SuggestedSteps,
  participation: Participation,
): NewMeasure | null {
  const chosen = chosenStep(step, suggested);
  if (!chosen || reason === '') return null;
  if (chosen.kind !== 'CONTENT_RESTRICTION') return { ...chosen, reason };
  return participation && { ...chosen, reason, participantId: participation.participantId };
}

/** What a measure without a report and one in the place of another both ask for. */
export function MeasureChoice({
  id,
  draft,
  suggested,
  participation,
  keepsStart,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly draft: MeasureDraft;
  readonly suggested: SuggestedSteps;
  readonly participation: Participation;
  /** It replaces a suspension or a ban, so a suspension runs from the first one's start. */
  readonly keepsStart: boolean;
  readonly disabled: boolean;
  readonly onChange: (draft: MeasureDraft) => void;
}) {
  return (
    <>
      <SelectField
        id={`${id}-reason`}
        label="사유 분류"
        required
        disabled={disabled}
        value={draft.reason}
        onChange={(event) => onChange({ ...draft, reason: event.target.value as ReportReason })}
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
        id={id}
        draft={draft.step}
        suggested={suggested}
        canRestrictContent={participation !== null}
        disabled={disabled}
        onChange={(step) => onChange({ ...draft, step })}
      />
      {keepsStart && draft.step.kind === 'SUSPENSION' && draft.step.severity !== 'CRITICAL' ? (
        <p className="text-caption text-fg-description">
          정지 기간은 처음 정지한 때부터 셉니다. 그 끝이 이미 지났으면 바꿀 수 없으니 취소하세요.
        </p>
      ) : null}
    </>
  );
}
