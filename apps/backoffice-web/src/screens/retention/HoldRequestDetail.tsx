'use client';

import type { Route } from 'next';
import type { ReactNode, Ref } from 'react';
import {
  RETENTION_HOLD_OVERDUE_MINUTES,
  RETENTION_HOLD_RETRY_MINUTES,
  type AccountListResponse,
  type RetentionRequestRejectReason,
} from '@repo/shared/backoffice';
import { accountName } from '@/ui/account-name';
import { Button } from '@/ui/Button';
import { formatKstDetail, shortId } from '@/ui/format';
import { RETENTION_REJECT_REASON_LABELS, RETENTION_RELEASE_REASON_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import type { ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TextLink } from '@/ui/TextLink';
import {
  HOLD_STAGE_LABELS,
  HOLD_STAGE_MEANING,
  holdReasonText,
  holdRequestName,
  holdRequestStage,
  requestTargetText,
  type HoldRequest,
} from './hold-request';
import { HoldDetailFrame } from './HoldDetailFrame';
import { RetentionDecisionForm } from './RetentionDecisionForm';

/** A request to place, continue or release a hold: what it asks, who decided it and whether it was carried out. */
export function HoldRequestDetail({
  request,
  accounts,
  self,
  canApprove,
  canHold,
  pending,
  failure,
  failureRef,
  headingRef,
  onApprove,
  onReject,
  onCancel,
}: {
  readonly request: HoldRequest;
  readonly accounts: AccountListResponse['accounts'] | null;
  readonly self: boolean;
  readonly canApprove: boolean;
  readonly canHold: boolean;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  /** Takes the focus to the words of the failure (`useRequestDecision`). */
  readonly failureRef: Ref<HTMLDivElement>;
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly onApprove: () => void;
  readonly onReject: (reason: RetentionRequestRejectReason) => void;
  readonly onCancel: () => void;
}) {
  const { content } = request;
  const stage = holdRequestStage(request);
  const caseId = content.retentionCaseId;
  const rows: [string, ReactNode][] = [
    content.kind === 'RETENTION_HOLD_RELEASE'
      ? ['푸는 사유', RETENTION_RELEASE_REASON_LABELS[content.releaseReason]]
      : ['보존 사유', holdReasonText(content)],
    ['근거 문서 번호', content.evidenceDocumentNumber],
    ['대상', requestTargetText(request)],
  ];
  if (content.kind === 'RETENTION_HOLD') {
    rows.push(['보존 기한', content.holdUntil ? formatKstDetail(content.holdUntil) : '기한 없음']);
  }
  // A closed request can outlive its hold, whose page is gone with it.
  if (caseId && (stage === 'pending' || stage === 'waiting')) {
    rows.push([
      '보존',
      <TextLink key="case" href={`/retention/holds?hold=${caseId}` as Route}>
        보존 {shortId(caseId)} 보기
      </TextLink>,
    ]);
  }
  if (request.earliestDisposeAfter && (stage === 'pending' || stage === 'waiting')) {
    rows.push(['가장 빠른 파기 예정', formatKstDetail(request.earliestDisposeAfter)]);
  }
  rows.push(
    ['요청자', accountName(accounts, request.requestedByAccountId)],
    ['요청 시각', formatKstDetail(request.createdAt)],
  );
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
  if (request.consumedAt) {
    rows.push(['반영 시각', formatKstDetail(request.consumedAt)]);
    if (request.appliedTargetCount !== undefined) {
      rows.push(['반영한 대상', `${request.appliedTargetCount}건`]);
    }
  }

  const mine = self && canHold;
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
    <Notice tone={failure.tone} role={failure.role} focusRef={failureRef}>
      {failure.text}
    </Notice>
  ) : null;
  let actions: ReactNode = notice;
  if (stage === 'pending' && canApprove) {
    actions = (
      <>
        {content.kind === 'RETENTION_HOLD_RELEASE' ? (
          <Notice tone="warning" role="status">
            승인하면 이 보존이 바로 풀립니다. 다른 보존이 없고 기한이 지난 정보는 다음 정리 작업에서
            지워지고 되돌릴 수 없습니다.
          </Notice>
        ) : null}
        <RetentionDecisionForm
          request={request}
          self={self}
          pending={pending}
          failure={failure}
          failureRef={failureRef}
          cancel={cancel}
          onApprove={onApprove}
          onReject={onReject}
        />
      </>
    );
  } else if (stage === 'pending' && mine) {
    actions = (
      <>
        {notice}
        {cancel}
      </>
    );
  } else if (stage === 'gone') {
    actions = (
      <>
        {notice}
        <Notice tone="danger" role="status">
          반영하기 전에 대상이 모두 파기돼 보존하지 못했습니다.
        </Notice>
      </>
    );
  } else if (stage === 'waiting') {
    actions = (
      <>
        {notice}
        <Notice tone="warning" role="status">
          승인됐지만 아직 반영되지 않았습니다. {RETENTION_HOLD_RETRY_MINUTES}분마다 자동으로 다시
          시도합니다. {RETENTION_HOLD_OVERDUE_MINUTES}분이 넘으면 경보가 갑니다.
        </Notice>
      </>
    );
  }

  return (
    <HoldDetailFrame
      eyebrow={`요청 ${shortId(request.id)}`}
      title={`${holdRequestName(request)} 요청`}
      headingRef={headingRef}
      rows={rows}
      actions={actions}
      badges={
        <>
          <StatusBadge meaning={HOLD_STAGE_MEANING[stage]}>{HOLD_STAGE_LABELS[stage]}</StatusBadge>
          {request.selfApproved ? <StatusBadge meaning="warning">자기 승인</StatusBadge> : null}
        </>
      }
    />
  );
}
