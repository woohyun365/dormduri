import { useState, type FormEvent } from 'react';
import type {
  BackofficeReportDecisionRequest,
  BackofficeReportDetailResponse,
} from '@repo/shared/backoffice';
import { REASON_LABELS, stopsAccount, type ReportReason } from '@/screens/measures/measure-labels';
import {
  chosenStep,
  EMPTY_STEP,
  MeasureFields,
  type StepDraft,
} from '@/screens/measures/MeasureFields';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { RESOLUTION_LABELS } from './report-labels';

type Resolution = BackofficeReportDecisionRequest['resolution'];
type ActionChoice = 'STEP' | 'FEEDBACK' | 'TEXT_ONLY';

const RESOLUTION_EFFECT: Record<Resolution, string> = {
  ACTION_TAKEN:
    '신고한 회원에게는 위반을 확인하고 조치했다고만 알립니다. 조치의 종류는 알리지 않습니다.',
  NO_ACTION: '검토했지만 조치하지 않습니다. 신고한 회원에게 추가 조치가 없다고 알립니다.',
  DISMISSED:
    '근거가 부족하거나 신고 대상이 아닐 때 고릅니다. 신고한 회원에게는 추가 조치가 없다고 알립니다.',
};

/**
 * The one decision that closes a report: the result, and for an action the category the operator found, the step and
 * whether the reported text is hidden. `onDecide` gets the request; `risky` says it stops the account.
 */
export function ReportDecisionForm({
  detail,
  pending,
  onDecide,
}: {
  readonly detail: BackofficeReportDetailResponse;
  readonly pending: boolean;
  readonly onDecide: (decision: BackofficeReportDecisionRequest, risky: boolean) => void;
}) {
  const { report, reportedMember, available } = detail;
  const [resolution, setResolution] = useState<Resolution | ''>('');
  const [reason, setReason] = useState<ReportReason>(report.reason);
  const [action, setAction] = useState<ActionChoice>('STEP');
  const [step, setStep] = useState<StepDraft>(EMPTY_STEP);
  const [hideText, setHideText] = useState(false);

  function request(): BackofficeReportDecisionRequest | null {
    if (resolution === '') return null;
    if (resolution !== 'ACTION_TAKEN') return { resolution };
    if (action === 'TEXT_ONLY') {
      return { resolution, reason, sanction: null, hideReportedText: true };
    }
    if (action === 'FEEDBACK') {
      return {
        resolution,
        reason: 'FALSE_PROFILE',
        sanction: { kind: 'FEEDBACK' },
        hideReportedText: hideText,
      };
    }
    const sanction = reportedMember ? chosenStep(step, reportedMember.suggestedSteps) : null;
    return sanction && { resolution, reason, sanction, hideReportedText: hideText };
  }
  const decision = request();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!decision) return;
    const sanction = decision.resolution === 'ACTION_TAKEN' ? decision.sanction : null;
    onDecide(
      decision,
      sanction !== null && sanction.kind !== 'FEEDBACK' && stopsAccount(sanction.kind),
    );
  }
  return (
    <form aria-label="신고 결정" className="flex flex-col gap-4" onSubmit={submit}>
      <div className="flex flex-col gap-1.5">
        <SelectField
          id="report-resolution"
          label="결과"
          required
          disabled={pending}
          value={resolution}
          aria-describedby="report-resolution-effect"
          onChange={(event) => setResolution(event.target.value as Resolution)}
        >
          <option value="" disabled>
            결과를 고르세요
          </option>
          {(Object.entries(RESOLUTION_LABELS) as [Resolution, string][]).map(([value, label]) => (
            <option
              key={value}
              value={value}
              disabled={value === 'ACTION_TAKEN' && !reportedMember}
            >
              {label}
            </option>
          ))}
        </SelectField>
        <p id="report-resolution-effect" className="text-caption text-fg-muted">
          {resolution === ''
            ? '결정하면 신고가 끝나고 바꿀 수 없습니다. 조치는 회원의 제재 이력에서 취소하거나 바꿀 수 있습니다.'
            : RESOLUTION_EFFECT[resolution]}
        </p>
      </div>
      {resolution === 'ACTION_TAKEN' && reportedMember ? (
        <>
          <SelectField
            id="report-action"
            label="무엇을 할지"
            disabled={pending}
            value={action}
            onChange={(event) => setAction(event.target.value as ActionChoice)}
          >
            <option value="STEP">조치하기</option>
            <option value="FEEDBACK">프로필 확인 안내만 보내기</option>
            <option value="TEXT_ONLY" disabled={!available.hideReportedText}>
              글만 가리기
            </option>
          </SelectField>
          {action === 'FEEDBACK' ? (
            <p className="text-caption text-fg-description">
              생활 습관이 실제와 다르다는 신고를 처음 받은 회원에게 프로필을 확인해 달라고 알립니다.
              사유는 허위 프로필로 남습니다.
            </p>
          ) : (
            <SelectField
              id="report-reason"
              label="확인한 사유"
              disabled={pending}
              value={reason}
              onChange={(event) => setReason(event.target.value as ReportReason)}
            >
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          )}
          {action === 'STEP' ? (
            <MeasureFields
              id="report-measure"
              draft={step}
              suggested={reportedMember.suggestedSteps}
              canRestrictContent={available.contentRestriction}
              withdrawn={reportedMember.withdrawn}
              disabled={pending}
              onChange={setStep}
            />
          ) : null}
          {action !== 'TEXT_ONLY' && available.hideReportedText ? (
            <label className="flex items-start gap-2 text-body text-fg-neutral">
              <input
                type="checkbox"
                className="mt-1 size-4 shrink-0 focus-ring"
                checked={hideText}
                disabled={pending}
                onChange={(event) => setHideText(event.target.checked)}
              />
              <span>
                신고된 글도 가리기
                <span className="block text-caption text-fg-muted">
                  다른 회원에게 보이지 않게 합니다. 30일 안에 되돌리지 않으면 지웁니다.
                </span>
              </span>
            </label>
          ) : null}
          {reportedMember.withdrawn ? (
            <p className="text-caption text-fg-description">
              탈퇴한 회원입니다. 알림은 가지 않고 기록만 남습니다.
            </p>
          ) : null}
        </>
      ) : null}
      <Button type="submit" className="self-start" disabled={pending || !decision}>
        결정하기
      </Button>
    </form>
  );
}
