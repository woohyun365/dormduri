'use client';

import type { Route } from 'next';
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import {
  RETENTION_HOLD_REVIEW_YEARS,
  type RetentionHoldDetailResponse,
  type RetentionHoldReleaseReason,
  type RetentionRequestCreate,
} from '@repo/shared/backoffice';
import { Button } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/fields';
import { formatKstDetail, shortId } from '@/ui/format';
import { RETENTION_RELEASE_REASON_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import type { ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TextLink } from '@/ui/TextLink';
import { countSummary } from './disclosure-request';
import { EvidenceField } from './EvidenceField';
import { endOfDay, holdReasonText, holdTargetText, holdUntilDays } from './hold-request';
import { HoldDetailFrame } from './HoldDetailFrame';

const RELEASE_REASONS = Object.entries(RETENTION_RELEASE_REASON_LABELS) as [
  RetentionHoldReleaseReason,
  string,
][];

/** A hold in force: what it keeps and why, when it is reviewed, and the officer's two requests about it. */
export function HoldDetail({
  detail,
  canHold,
  pending,
  failure,
  failureRef,
  renderedAt,
  headingRef,
  onRequest,
}: {
  readonly detail: RetentionHoldDetailResponse;
  readonly canHold: boolean;
  readonly pending: boolean;
  readonly failure: ResultMessage | null;
  /** Takes the focus to the words of the failure (`useRequestDecision`). */
  readonly failureRef: Ref<HTMLDivElement>;
  readonly renderedAt: string;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onRequest: (request: RetentionRequestCreate) => void;
}) {
  const { hold, target } = detail;
  const [asking, setAsking] = useState<'continue' | 'release' | null>(null);
  // The pressed button leaves with each switch: focus goes to the form that opened, or back to the head once it closed.
  const formRef = useRef<HTMLFormElement>(null);
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking) formRef.current?.focus();
    else if (wasAsking.current) headingRef.current?.focus();
    wasAsking.current = asking !== null;
  }, [asking, headingRef]);
  const days = holdUntilDays(renderedAt);
  // Later than the end now, and never a day already gone.
  const continueDays = hold.holdUntil ? [days.min, holdUntilDays(hold.holdUntil).min].sort() : [];
  const rows: [string, ReactNode][] = [
    ['보존 사유', holdReasonText(hold)],
    ['근거 문서 번호', hold.evidenceDocumentNumber ?? '요청 기록이 정리됨'],
    ['식별 정보', `${hold.identityCount}건`],
    ['보관 기록', hold.vaultObjectCounts.length ? countSummary(hold.vaultObjectCounts) : '없음'],
    ['보존 기한', hold.holdUntil ? formatKstDetail(hold.holdUntil) : '기한 없음'],
    ['다음 검토', hold.reviewDueAt ? formatKstDetail(hold.reviewDueAt) : '검토 대상 아님'],
    ['보존한 시각', formatKstDetail(hold.placedAt)],
  ];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const evidenceDocumentNumber = String(form.get('evidence') ?? '').trim();
    if (asking === 'release') {
      onRequest({
        kind: 'RETENTION_HOLD_RELEASE',
        retentionCaseId: hold.retentionCaseId,
        releaseReason: String(form.get('reason')) as RetentionHoldReleaseReason,
        evidenceDocumentNumber,
      });
      return;
    }
    onRequest({
      kind: 'RETENTION_HOLD',
      reason: hold.reason,
      ...(hold.legalHoldReason ? { legalHoldReason: hold.legalHoldReason } : {}),
      evidenceDocumentNumber,
      target,
      holdUntil: hold.holdUntil ? endOfDay(String(form.get('until'))) : null,
      retentionCaseId: hold.retentionCaseId,
    });
  }

  const notice = failure ? (
    <Notice tone={failure.tone} role={failure.role} focusRef={failureRef}>
      {failure.text}
    </Notice>
  ) : null;
  let actions: ReactNode = notice;
  if (hold.openRequest) {
    const { id, kind, status } = hold.openRequest;
    // The approval that placed the hold can still wait to reach its last targets, so only an undecided one is surely a
    // request to continue.
    const asked =
      kind === 'RETENTION_HOLD_RELEASE' ? '풀기' : status === 'PENDING' ? '계속' : '보존';
    actions = (
      <p className="text-body text-fg-description">
        이 보존에는 {status === 'PENDING' ? '승인을 기다리는' : '실행을 기다리는'} {asked} 요청이
        있습니다.{' '}
        <TextLink
          href={
            `/retention/holds?view=${status === 'PENDING' ? 'pending' : 'waiting'}&request=${id}` as Route
          }
        >
          요청 {shortId(id)} 보기
        </TextLink>
      </p>
    );
  } else if (canHold && !asking) {
    actions = (
      <>
        {notice}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAsking('continue')}>계속 보존 요청</Button>
          <Button tone="danger" onClick={() => setAsking('release')}>
            보존 풀기 요청
          </Button>
        </div>
      </>
    );
  } else if (canHold && asking) {
    const releasing = asking === 'release';
    actions = (
      <form
        ref={formRef}
        tabIndex={-1}
        aria-label={releasing ? '보존 풀기 요청' : '계속 보존 요청'}
        className="flex flex-col gap-4 rounded-control focus-ring"
        onSubmit={submit}
      >
        <p className="text-body text-fg-description">
          {releasing
            ? '승인되면 이 보존에 담긴 정보가 모두 풀립니다. 다른 보존이 없고 기한이 지난 정보는 다음 정리 작업에서 지워지고 되돌릴 수 없습니다.'
            : hold.holdUntil
              ? '승인되면 보존 기한을 고른 날로 늘립니다. 지금 기한보다 줄일 수는 없습니다.'
              : `승인되면 다음 검토가 승인한 날부터 ${RETENTION_HOLD_REVIEW_YEARS}년 뒤로 바뀝니다. 기한 없음은 그대로입니다.`}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {releasing ? (
            <SelectField
              id="hold-release-reason"
              name="reason"
              label="푸는 사유"
              required
              defaultValue=""
            >
              <option value="">고르세요</option>
              {RELEASE_REASONS.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </SelectField>
          ) : null}
          <EvidenceField id="hold-evidence" />
          {!releasing && hold.holdUntil ? (
            <TextField
              id="hold-until"
              name="until"
              type="date"
              label="보존할 마지막 날"
              required
              min={continueDays.at(-1)}
              max={hold.reason === 'LEGAL_HOLD' ? undefined : days.max}
            />
          ) : null}
        </div>
        {notice}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" tone={releasing ? 'danger' : 'primary'} disabled={pending}>
            {pending ? '요청하는 중' : '요청 보내기'}
          </Button>
          <Button tone="secondary" disabled={pending} onClick={() => setAsking(null)}>
            닫기
          </Button>
        </div>
      </form>
    );
  }

  return (
    <HoldDetailFrame
      eyebrow={`보존 ${shortId(hold.retentionCaseId)}`}
      title={holdTargetText(hold)}
      headingRef={headingRef}
      rows={rows}
      actions={actions}
      badges={
        <StatusBadge meaning={hold.reviewDue ? 'warning' : 'info'}>
          {hold.reviewDue ? '검토 필요' : '보존 중'}
        </StatusBadge>
      }
    />
  );
}
