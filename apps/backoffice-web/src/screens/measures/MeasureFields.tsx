import { SANCTION_HISTORY_DAYS } from '@repo/safety-util';
import type { NewMeasure } from '@repo/shared/backoffice';
import { SelectField, TextAreaField } from '@/ui/fields';
import {
  HOLD_LABELS,
  SEVERITY_LABELS,
  STEP_LABELS,
  stepEffect,
  type Severity,
  type StepKind,
  type SuggestedSteps,
} from './measure-labels';

type Hold = keyof typeof HOLD_LABELS;
type Step = Pick<NewMeasure, 'severity' | 'stepOverrideReason'> &
  (
    | { readonly kind: Exclude<StepKind, 'CONTENT_RESTRICTION'> }
    | { readonly kind: 'CONTENT_RESTRICTION'; readonly participationHold: Hold }
  );

/** What the operator chose so far. Until the severity is chosen there is no suggested step. */
export type StepDraft = {
  readonly severity: Severity | '';
  readonly kind: StepKind | '';
  readonly participationHold: Hold;
  readonly stepOverrideReason: string;
};

export const EMPTY_STEP: StepDraft = {
  severity: '',
  kind: '',
  participationHold: 'HIDE',
  stepOverrideReason: '',
};

function overrides(draft: StepDraft, suggested: SuggestedSteps): boolean {
  return draft.severity !== '' && draft.kind !== '' && draft.kind !== suggested[draft.severity];
}

/** The step the API takes, or null while something is missing. */
export function chosenStep(draft: StepDraft, suggested: SuggestedSteps): Step | null {
  const { severity, kind, participationHold } = draft;
  if (severity === '' || kind === '') return null;
  const why = draft.stepOverrideReason.trim();
  const differs = overrides(draft, suggested);
  if (differs && why === '') return null;
  const shared = { severity, stepOverrideReason: differs ? why : null };
  return kind === 'CONTENT_RESTRICTION'
    ? { ...shared, kind, participationHold }
    : { ...shared, kind };
}

/**
 * The severity and the step, with the step the ladder suggests for the member's record already chosen
 * (incident-enforcement.md 제재 사다리). Another step asks why.
 */
export function MeasureFields({
  id,
  draft,
  suggested,
  canRestrictContent,
  withdrawn = false,
  disabled,
  onChange,
}: {
  readonly id: string;
  readonly draft: StepDraft;
  readonly suggested: SuggestedSteps;
  /** The member is in a season that has not ended. */
  readonly canRestrictContent: boolean;
  /** A measure on such a member is a record only. */
  readonly withdrawn?: boolean;
  readonly disabled: boolean;
  readonly onChange: (draft: StepDraft) => void;
}) {
  const { severity, kind } = draft;
  return (
    <>
      <SelectField
        id={`${id}-severity`}
        label="위반 정도"
        required
        disabled={disabled}
        value={severity}
        onChange={(event) => {
          const next = event.target.value as Severity;
          const step = suggested[next];
          onChange({
            ...draft,
            severity: next,
            kind: step === 'CONTENT_RESTRICTION' && !canRestrictContent ? '' : step,
          });
        }}
      >
        <option value="" disabled>
          정도를 고르세요
        </option>
        {Object.entries(SEVERITY_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>
      {severity === '' ? null : (
        <div className="flex flex-col gap-1.5">
          <SelectField
            id={`${id}-kind`}
            label="조치"
            required
            disabled={disabled}
            value={kind}
            aria-describedby={`${id}-kind-effect`}
            onChange={(event) => onChange({ ...draft, kind: event.target.value as StepKind })}
          >
            <option value="" disabled>
              조치를 고르세요
            </option>
            {(Object.entries(STEP_LABELS) as [StepKind, string][]).map(([value, label]) => (
              <option
                key={value}
                value={value}
                disabled={value === 'CONTENT_RESTRICTION' && !canRestrictContent}
              >
                {value === suggested[severity] ? `${label}(제안)` : label}
              </option>
            ))}
          </SelectField>
          <p id={`${id}-kind-effect`} className="text-caption text-fg-muted">
            {kind === ''
              ? `제안하는 조치는 ${STEP_LABELS[suggested[severity]]}이지만, 진행 중인 시즌 참여가 없어 고를 수 없습니다.`
              : withdrawn
                ? '탈퇴한 회원이라 이용 제한은 걸리지 않습니다.'
                : stepEffect(kind, severity)}
          </p>
        </div>
      )}
      {kind === 'CONTENT_RESTRICTION' ? (
        <SelectField
          id={`${id}-hold`}
          label="제한 범위"
          disabled={disabled}
          value={draft.participationHold}
          onChange={(event) =>
            onChange({ ...draft, participationHold: event.target.value as Hold })
          }
        >
          {Object.entries(HOLD_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      ) : null}
      {severity !== '' && overrides(draft, suggested) ? (
        <TextAreaField
          id={`${id}-override`}
          label="제안과 다르게 정한 이유(필수)"
          hint={`지난 ${SANCTION_HISTORY_DAYS / 365}년의 기록으로 제안한 조치는 ${STEP_LABELS[suggested[severity]]}입니다. 이유는 회원에게 보이지 않습니다.`}
          required
          disabled={disabled}
          maxLength={500}
          value={draft.stepOverrideReason}
          onChange={(event) => onChange({ ...draft, stepOverrideReason: event.target.value })}
        />
      ) : null}
    </>
  );
}
