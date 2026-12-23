'use client';

import { useState, type FormEvent, type ReactNode, type Ref } from 'react';
import type { AccountListResponse, RetentionRequestRejectReason } from '@repo/shared/backoffice';
import { accountName } from '@/ui/account-name';
import { Button } from '@/ui/Button';
import { SelectField } from '@/ui/fields';
import { formatKstDetail, shortId } from '@/ui/format';
import { RETENTION_REASON_LABELS, RETENTION_REJECT_REASON_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { failureText, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import {
  DISCLOSURE_STAGE_LABELS,
  DISCLOSURE_STAGE_MEANING,
  itemSummary,
  OPEN_AFTER_END,
  openDeadline,
  targetSummary,
  type DisclosureRequest,
  type DisclosureStage,
} from './disclosure-request';

const REJECT_REASONS = Object.keys(
  RETENTION_REJECT_REASON_LABELS,
) as RetentionRequestRejectReason[];

/**
 * The decision of a request to open retained data. The shared `DecisionForm` asks for a sentence; here a rejection
 * takes a code (operator-access OA-R7) and an approval takes nothing: when the requester is the one active approver,
 * the evidence document number of the request stands for the reason (OA-R11).
 */
function RetentionDecisionForm({
  request,
  self,
  pending,
  failure,
  cancel,
  onApprove,
  onReject,
}: {
  readonly request: DisclosureRequest;
  readonly self: boolean;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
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
            사유·근거 문서 번호와 대상이 맞는지 확인하세요. 결정 전에 passkey로 다시 확인합니다.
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
        <Notice tone={shown.tone} role={shown.role}>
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

/** The chosen request: what it asks to open and why, who decided it, and what this operator can do with it now. */
export function DisclosureRequestDetail({
  request,
  stage,
  accounts,
  self,
  canApprove,
  canRequest,
  pending,
  sessionOver,
  failure,
  headingRef,
  onApprove,
  onReject,
  onCancel,
  onOpen,
}: {
  readonly request: DisclosureRequest;
  readonly stage: DisclosureStage;
  readonly accounts: AccountListResponse['accounts'] | null;
  /** The viewer made this request. */
  readonly self: boolean;
  readonly canApprove: boolean;
  readonly canRequest: boolean;
  readonly pending: boolean;
  /** The shell says that the session ended: nothing opens until the page is read again. */
  readonly sessionOver: boolean;
  /** The failure of the last action, shown in the action area. */
  readonly failure: ResultMessage | null;
  readonly headingRef?: Ref<HTMLHeadingElement>;
  readonly onApprove: () => void;
  readonly onReject: (reason: RetentionRequestRejectReason) => void;
  readonly onCancel: () => void;
  readonly onOpen: () => void;
}) {
  const { content } = request;
  const mine = self && canRequest;
  const rows: [string, ReactNode][] = [
    ['사유', RETENTION_REASON_LABELS[content.reason]],
    ['근거 문서 번호', content.evidenceDocumentNumber],
    ['대상', targetSummary(request)],
    ['열람 항목', itemSummary(request)],
    ['파일로 내려받기', content.includeExport ? '포함' : '포함 안 함'],
    ['요청자', accountName(accounts, request.requestedByAccountId)],
    ['요청 시각', formatKstDetail(request.createdAt)],
  ];
  if (stage === 'pending') rows.push(['결정 기한', formatKstDetail(request.expiresAt)]);
  if (request.decidedByAccountId) {
    rows.push(
      ['결정자', accountName(accounts, request.decidedByAccountId)],
      ['결정 시각', formatKstDetail(request.closedAt)],
    );
  } else if (request.closedAt) {
    rows.push(['닫힌 시각', formatKstDetail(request.closedAt)]);
  }
  if (request.decisionReason) {
    rows.push(['거절 사유', RETENTION_REJECT_REASON_LABELS[request.decisionReason]]);
  }
  if (stage === 'ready' || stage === 'lapsed') {
    rows.push(['열람 기한', formatKstDetail(openDeadline(request))]);
  }
  if (request.consumedAt) rows.push(['연 시각', formatKstDetail(request.consumedAt)]);

  const cancel = mine ? (
    <Button
      tone="secondary"
      disabled={pending}
      onClick={onCancel}
      className={canApprove ? 'ml-auto' : 'self-start'}
    >
      요청 취소
    </Button>
  ) : null;
  const notice = failure ? (
    <Notice tone={failure.tone} role={failure.role}>
      {failure.text}
    </Notice>
  ) : null;

  let actions: ReactNode = notice;
  if (stage === 'pending' && canApprove) {
    actions = (
      <RetentionDecisionForm
        request={request}
        self={self}
        pending={pending}
        failure={failure}
        cancel={cancel}
        onApprove={onApprove}
        onReject={onReject}
      />
    );
  } else if (stage === 'pending' && mine) {
    actions = (
      <>
        {notice}
        {cancel}
      </>
    );
  } else if (stage === 'ready' && mine) {
    actions = (
      <>
        <p className="text-body text-fg-description">
          열람 기한 안에 한 번 열 수 있습니다. 연 결과는 이 화면에서만 보입니다.
        </p>
        {notice}
        {sessionOver ? (
          <Notice tone="warning" role="status">
            {OPEN_AFTER_END}
          </Notice>
        ) : null}
        <Button className="self-start" disabled={pending || sessionOver} onClick={onOpen}>
          보존 정보 열기
        </Button>
      </>
    );
  }

  return (
    <section
      aria-labelledby="retention-request-heading"
      className="flex min-w-0 flex-col rounded-card border border-stroke-subtle bg-layer-default"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stroke-subtle px-card py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption text-fg-muted">요청 {shortId(request.id)}</p>
          <h2
            ref={headingRef}
            id="retention-request-heading"
            tabIndex={-1}
            className="rounded-control text-title-2 font-semibold text-fg-neutral focus-ring"
          >
            보존 정보 열람 · {targetSummary(request)}
          </h2>
        </div>
        <div className="flex flex-col items-end gap-1">
          <StatusBadge meaning={DISCLOSURE_STAGE_MEANING[stage]}>
            {DISCLOSURE_STAGE_LABELS[stage]}
          </StatusBadge>
          {request.selfApproved ? <StatusBadge meaning="warning">자기 승인</StatusBadge> : null}
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-3 px-card py-4 sm:grid-cols-2">
        {rows.map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption font-semibold text-fg-muted">{label}</dt>
            <dd className="text-body text-fg-neutral tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {actions ? (
        <div className="flex flex-col gap-3 border-t border-stroke-subtle bg-layer-muted px-card py-4">
          {actions}
        </div>
      ) : null}
    </section>
  );
}
