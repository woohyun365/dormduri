'use client';

import { useState, type FormEvent, type ReactNode, type Ref } from 'react';
import type { RetentionRequestRejectReason } from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { shortId } from '@/ui/format';
import { RETENTION_REJECT_REASON_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { failureText, type ResultMessage } from '@/ui/result-message';

const REJECT_REASONS = Object.keys(
  RETENTION_REJECT_REASON_LABELS,
) as RetentionRequestRejectReason[];

/**
 * The decision of a request about retained data. The shared `DecisionForm` asks for a sentence; here a rejection
 * takes a code (operator-access OA-R7) and an approval takes nothing: when the requester is the one active approver,
 * the evidence document number of the request stands for the reason (OA-R11).
 */
export function RetentionDecisionForm({
  request,
  self,
  pending,
  failure,
  failureRef,
  cancel,
  onApprove,
  onReject,
}: {
  readonly request: { readonly id: string };
  readonly self: boolean;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  /** Takes the focus to the words of the failure (`useRequestDecision`). */
  readonly failureRef: Ref<HTMLDivElement>;
  readonly cancel: ReactNode;
  readonly onApprove: () => void;
  readonly onReject: (reason: RetentionRequestRejectReason) => void;
}) {
  const [missing, setMissing] = useState(false);
  const shown = missing ? failureText('거절 사유를 고르세요.') : failure;

  function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '');
    const reject = submitter?.value === 'reject';
    setMissing(reject && !reason);
    if (!reject) onApprove();
    else if (reason) onReject(reason as RetentionRequestRejectReason);
  }

  return (
    <form
      aria-label={`요청 ${shortId(request.id)} 결정`}
      className="flex flex-col gap-3"
      onSubmit={decide}
    >
      {self ? (
        <p className="text-body text-fg-description">
          승인 권한을 가진 운영자가 나 하나뿐일 때만 내 요청을 승인할 수 있습니다. 근거 문서 번호가
          승인 사유로 남고, 자기 승인은 감사에 표시되고 경보가 갑니다.
        </p>
      ) : (
        <>
          <p className="text-body text-fg-description">
            사유·근거 문서 번호와 대상이 맞는지 확인하세요.
          </p>
          <SelectField
            id={`retention-reject-reason-${request.id}`}
            name="reason"
            label="거절 사유(거절할 때 필수)"
            defaultValue=""
          >
            <option value="">고르세요</option>
            {REJECT_REASONS.map((code) => (
              <option key={code} value={code}>
                {RETENTION_REJECT_REASON_LABELS[code]}
              </option>
            ))}
          </SelectField>
        </>
      )}
      {shown ? (
        <Notice tone={shown.tone} role={shown.role} focusRef={failureRef}>
          {shown.text}
        </Notice>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" value="approve" disabled={pending}>
          승인
        </Button>
        {self ? null : (
          <Button type="submit" value="reject" tone="danger" disabled={pending}>
            거절
          </Button>
        )}
        {cancel}
      </div>
    </form>
  );
}
