import { useState, type FormEvent } from 'react';
import type {
  BackofficeAppealDecisionRequest,
  BackofficeAppealDetailResponse,
} from '@repo/shared/backoffice';
import { stopsAccount } from '@/screens/measures/measure-labels';
import { chosenMeasure, emptyMeasure, MeasureChoice } from '@/screens/measures/MeasureChoice';
import { Button } from '@/ui/Button';
import { SelectField, TextAreaField } from '@/ui/fields';
import {
  DECISION_LABELS,
  decisionEffect,
  onlyUpheld,
  openDecisions,
  type AppealDecision,
} from './appeal-labels';

type Request = BackofficeAppealDecisionRequest;
/** The decision without the time of the state the operator saw, which the screen adds when it sends. */
export type ChosenDecision = Request extends infer Each
  ? Each extends Request
    ? Omit<Each, 'expectedStatusChangedAt'>
    : never
  : never;

/**
 * The one decision that ends an appeal against a measure: what happens to the measure, why (for the operators), and the
 * answer the member reads. `answer` lives in the screen, which asks before it is lost.
 */
export function AppealDecisionForm({
  detail: { measure, participation },
  answer,
  pending,
  onAnswer,
  onDecide,
}: {
  readonly detail: BackofficeAppealDetailResponse;
  readonly answer: string;
  readonly pending: boolean;
  readonly onAnswer: (answer: string) => void;
  readonly onDecide: (decision: ChosenDecision) => void;
}) {
  const decisions = openDecisions(measure);
  const [picked, setPicked] = useState<AppealDecision | ''>('');
  // With one way to end it there is nothing to choose. The appeal read again may no longer offer what was picked.
  const decision =
    decisions.length === 1
      ? decisions[0]!
      : decisions.includes(picked as AppealDecision)
        ? picked
        : '';
  const sanction = measure?.record === 'SANCTION' ? measure : null;
  const [replacement, setReplacement] = useState(() => emptyMeasure(sanction?.reason));
  const [note, setNote] = useState('');
  const steps = sanction?.replacementSteps ?? null;

  function chosen(): ChosenDecision | null {
    const [message, reason] = [answer.trim(), note.trim()];
    if (decision === '' || message === '') return null;
    if (decision === 'UPHELD' || decision === 'ALREADY_CLOSED') return { decision, message };
    if (reason === '') return null;
    if (decision === 'REVOKED') return { decision, message, reason };
    const next = steps && chosenMeasure(replacement, steps, participation);
    return next && { decision, message, reason, measure: next };
  }
  const request = chosen();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request) onDecide(request);
  }
  return (
    <form aria-label="이의 결정" className="flex flex-col gap-4" onSubmit={submit}>
      {decisions.length === 1 ? (
        <p className="text-body text-fg-neutral">
          {measure === null
            ? '조치 기록이 지워져 유지로만 끝낼 수 있습니다.'
            : decision === 'UPHELD'
              ? onlyUpheld(measure)
              : decisionEffect('ALREADY_CLOSED', measure)}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <SelectField
            id="appeal-decision-kind"
            label="결과"
            required
            disabled={pending}
            value={decision}
            aria-describedby="appeal-decision-effect"
            onChange={(event) => setPicked(event.target.value as AppealDecision)}
          >
            <option value="" disabled>
              결과를 고르세요
            </option>
            {decisions.map((value) => (
              <option key={value} value={value}>
                {DECISION_LABELS[value]}
              </option>
            ))}
          </SelectField>
          <p id="appeal-decision-effect" className="text-caption text-fg-muted">
            {decision === '' ? null : decisionEffect(decision, measure)}
          </p>
        </div>
      )}
      {decision === 'CHANGED' && steps ? (
        <MeasureChoice
          id="appeal-measure"
          draft={replacement}
          suggested={steps}
          participation={participation}
          keepsStart={stopsAccount(sanction?.kind)}
          disabled={pending}
          onChange={setReplacement}
        />
      ) : null}
      {decision === 'REVOKED' || decision === 'CHANGED' ? (
        <TextAreaField
          id="appeal-note"
          label={decision === 'REVOKED' ? '철회하는 이유(필수)' : '바꾸는 이유(필수)'}
          hint="회원에게 보이지 않습니다. 개인정보는 쓰지 마세요."
          required
          disabled={pending}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      ) : null}
      <TextAreaField
        id="appeal-answer"
        label="회원에게 보낼 답변(필수)"
        hint="결정한 이유를 적어 주세요. 신고한 사람이나 다른 회원의 정보는 쓰지 마세요."
        rows={8}
        required
        maxLength={4_000}
        readOnly={pending}
        value={answer}
        onChange={(event) => onAnswer(event.target.value)}
      />
      <Button type="submit" className="self-start" disabled={pending || !request}>
        결정하기
      </Button>
    </form>
  );
}
