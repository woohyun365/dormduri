'use client';

import type { Route } from 'next';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  BackofficeReportCommandResponse,
  BackofficeReportDecisionRequest,
  BackofficeReportDetailResponse,
  MemberMeasure,
} from '@repo/shared/backoffice';
import { postBff } from '@/client/bff-client';
import { withReauthentication } from '@/client/passkeys';
import { useRemovedBySessionEnd } from '@/client/session-end';
import { REASON_LABELS, STEP_LABELS } from '@/screens/measures/measure-labels';
import { MeasureTable } from '@/screens/measures/MeasureTable';
import { Button } from '@/ui/Button';
import { Card } from '@/ui/Card';
import { formatKstDetail } from '@/ui/format';
import { OPERATIONS_RISK_TIER_LABELS } from '@/ui/labels';
import { Notice } from '@/ui/Notice';
import { Overlay } from '@/ui/Overlay';
import { PageHeader } from '@/ui/PageHeader';
import { failureText, success, useFailure, type ResultMessage } from '@/ui/result-message';
import { StatusBadge } from '@/ui/status';
import { TimeText } from '@/ui/text';
import { TextLink } from '@/ui/TextLink';
import {
  AUTHOR_LABELS,
  MISSING_TEXT,
  REPORT_STATUS,
  RESOLUTION_LABELS,
  TARGET_LABELS,
  TEXT_KIND_LABELS,
} from './report-labels';
import { ReportDecisionForm } from './ReportDecisionForm';

type Stage = Omit<BackofficeReportCommandResponse, 'reportId'>;
type ActionTaken = Extract<BackofficeReportDecisionRequest, { resolution: 'ACTION_TAKEN' }>;
type ReportedMember = NonNullable<BackofficeReportDetailResponse['reportedMember']>;

function Fact({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt className="font-semibold text-fg-muted">{label}</dt>
      <dd className="min-w-0 text-fg-neutral tabular-nums wrap-anywhere">{children}</dd>
    </>
  );
}

function sanctionStateOf(
  { revokedAt, replaced, endsAt }: ReportedMember['sanctions'][number],
  now: number,
) {
  if (replaced) return 'REPLACED';
  if (revokedAt) return 'REVOKED';
  return endsAt && Date.parse(endsAt) <= now ? 'ENDED' : 'ACTIVE';
}

/** The member's measures in the last three years as the report detail carries them, without the notes of the record. */
function measuresOf({ sanctions, contentMeasures }: ReportedMember, now: number): MemberMeasure[] {
  return [
    ...sanctions.map((sanction): MemberMeasure => ({
      record: 'SANCTION',
      id: sanction.id,
      kind: sanction.kind,
      state: sanctionStateOf(sanction, now),
      severity: sanction.severity,
      reason: sanction.reason,
      reportId: null,
      basis: null,
      startsAt: sanction.startsAt,
      endsAt: sanction.endsAt,
      closedAt: sanction.revokedAt,
      closeReason: null,
      replacementSteps: null,
    })),
    ...contentMeasures.map((measure): MemberMeasure => ({
      record: 'CONTENT_MEASURE',
      id: measure.id,
      targetType: measure.targetType,
      state: measure.status,
      reason: measure.reason,
      reportId: null,
      startsAt: measure.hiddenAt,
      closedAt: measure.closedAt,
      closeReason: null,
    })),
  ].sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
}

type ReportProps = {
  readonly detail: BackofficeReportDetailResponse;
  readonly canDecide: boolean;
  readonly canOpenMember: boolean;
  readonly renderedAt: string;
};

/** One report. What members wrote goes away when the session ends. */
export function ReportScreen({
  readId,
  ...report
}: ReportProps & {
  /** One for each server read of the report: a read taken away stays away, a new one shows. */
  readonly readId: string;
}) {
  const removed = useRemovedBySessionEnd(readId);
  return (
    <>
      <PageHeader
        title="신고"
        actions={
          <TextLink href={'/reports' as Route} className="text-body">
            열린 신고 보기
          </TextLink>
        }
      />
      {removed ? (
        <Notice tone="info" role="status">
          접속이 끝나 신고 내용을 지웠습니다. 다시 로그인한 뒤 여세요.
        </Notice>
      ) : (
        <Report {...report} />
      )}
    </>
  );
}

/**
 * What came in, the reported texts, the reported member's record and the decision. Reading it is recorded as a view
 * (operator-access.md OA-R12), so an action draws the API's answer instead of reading again.
 */
function Report({ detail, canDecide, canOpenMember, renderedAt }: ReportProps) {
  const { report, reportedTexts, reportedMember } = detail;
  const failure = useFailure();
  const [stage, setStage] = useState<Stage>(report);
  /** What this screen decided: the texts and the record below were read before it. */
  const [taken, setTaken] = useState<ActionTaken | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ResultMessage | null>(null);
  const [confirming, setConfirming] = useState<BackofficeReportDecisionRequest | null>(null);
  const [dialogFailure, setDialogFailure] = useState<ResultMessage | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) resultRef.current?.focus();
  }, [message]);

  async function startReview() {
    setPending(true);
    setMessage(null);
    const result = await postBff<BackofficeReportCommandResponse>(
      `/api/reports/${report.id}/review-start`,
    );
    setPending(false);
    if (!result.ok) return setMessage(failure(result.code));
    setStage(result.data);
    setMessage(success('검토를 시작했습니다. 신고한 회원에게 검토 중으로 보입니다.'));
  }

  async function decide(decision: BackofficeReportDecisionRequest) {
    setPending(true);
    setMessage(null);
    setDialogFailure(null);
    const result = await withReauthentication(() =>
      postBff<BackofficeReportCommandResponse>(`/api/reports/${report.id}/decision`, decision),
    );
    setPending(false);
    if (!result.ok) {
      const shown =
        result.code === 'conflict'
          ? failureText(
              '결정하지 못했습니다. 다른 운영자가 먼저 처리했거나, 회원의 기록이 바뀌어 제안한 조치가 달라졌습니다. 신고를 다시 여세요.',
            )
          : failure(result.code);
      return confirming ? setDialogFailure(shown) : setMessage(shown);
    }
    setConfirming(null);
    setStage(result.data);
    setTaken(decision.resolution === 'ACTION_TAKEN' ? decision : null);
    setMessage(
      success(
        decision.resolution === 'ACTION_TAKEN' && !reportedMember?.withdrawn
          ? '결정했습니다. 조치하고 두 회원에게 알렸습니다.'
          : '결정했습니다. 신고한 회원에게 결과를 알렸습니다.',
      ),
    );
  }

  const status = REPORT_STATUS[stage.status];
  const open = stage.status !== 'RESOLVED';
  const texts = reportedTexts.map((item) =>
    taken?.hideReportedText && item.reported && item.state === 'SHOWN'
      ? { ...item, state: 'HIDDEN' as const }
      : item,
  );
  const measures = reportedMember ? measuresOf(reportedMember, Date.parse(renderedAt)) : [];
  const confirmed =
    confirming?.resolution === 'ACTION_TAKEN' && confirming.sanction ? confirming.sanction : null;
  return (
    <>
      {message ? (
        <Notice tone={message.tone} role={message.role} focusRef={resultRef}>
          {message.text}
        </Notice>
      ) : null}
      <Card
        id="report"
        title={`${TARGET_LABELS[report.targetType]} 신고`}
        action={<StatusBadge meaning={status.meaning}>{status.label}</StatusBadge>}
      >
        <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
          <Fact label="위험 등급">{OPERATIONS_RISK_TIER_LABELS[report.riskTier]}</Fact>
          <Fact label="사유">{REASON_LABELS[report.reason]}</Fact>
          <Fact label="신고 설명">
            <span className="whitespace-pre-wrap">{report.detail ?? '남긴 설명이 없습니다.'}</span>
          </Fact>
          {report.attachmentCount > 0 ? <Fact label="첨부">{report.attachmentCount}개</Fact> : null}
          {report.targetDisplayName ? (
            <Fact label="신고 당시 닉네임">{report.targetDisplayName}</Fact>
          ) : null}
          {report.season ? <Fact label="시즌">{report.season.name}</Fact> : null}
          <Fact label="신고한 회원 id">{report.reporterUserId}</Fact>
          <Fact label="신고 id">{report.id}</Fact>
          <Fact label="받은 때">
            <TimeText text={formatKstDetail(report.receivedAt)} />
          </Fact>
          {stage.reviewStartedAt ? (
            <Fact label="검토 시작">
              <TimeText text={formatKstDetail(stage.reviewStartedAt)} />
            </Fact>
          ) : null}
          {stage.closedAt ? (
            <Fact label="처리 완료">
              <TimeText text={formatKstDetail(stage.closedAt)} />
            </Fact>
          ) : null}
          {stage.resolution ? (
            <Fact label="결과">{RESOLUTION_LABELS[stage.resolution]}</Fact>
          ) : null}
        </dl>
        {canDecide && stage.status === 'SUBMITTED' ? (
          <Button
            tone="secondary"
            className="self-start"
            disabled={pending}
            onClick={() => void startReview()}
          >
            검토 시작
          </Button>
        ) : null}
      </Card>
      {reportedTexts.length ? (
        <Card id="report-texts" title="신고된 글">
          <ol className="flex flex-col gap-3">
            {texts.map((item, index) => (
              <li
                key={`${item.sentAt ?? ''}-${index}`}
                className={`flex flex-col gap-1.5 rounded-card border px-4 py-3 ${
                  item.reported ? 'border-stroke-warning' : 'border-stroke-subtle'
                } ${item.author === 'REPORTER' ? 'bg-layer-muted' : ''}`}
              >
                <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <span className="text-label font-semibold text-fg-label">
                    {AUTHOR_LABELS[item.author]} · {TEXT_KIND_LABELS[item.kind]}
                  </span>
                  {item.sentAt ? (
                    <span className="text-caption text-fg-muted tabular-nums">
                      <TimeText text={formatKstDetail(item.sentAt)} />
                    </span>
                  ) : null}
                </p>
                {item.reported || item.state === 'HIDDEN' ? (
                  <span className="flex flex-wrap gap-3">
                    {item.reported ? <StatusBadge meaning="warning">신고된 글</StatusBadge> : null}
                    {item.state === 'HIDDEN' ? (
                      <StatusBadge meaning="pending">가려 둔 글</StatusBadge>
                    ) : null}
                  </span>
                ) : null}
                {item.state === 'SHOWN' || item.state === 'HIDDEN' ? (
                  <p className="text-body whitespace-pre-wrap text-fg-neutral wrap-anywhere">
                    {item.text}
                  </p>
                ) : (
                  <p className="text-body text-fg-muted">{MISSING_TEXT[item.state]}</p>
                )}
              </li>
            ))}
          </ol>
        </Card>
      ) : null}
      {reportedMember ? (
        <Card
          id="report-member"
          title="신고받은 회원"
          flush
          action={
            canOpenMember ? (
              <TextLink
                href={`/users/${reportedMember.userId}?purpose=REPORT_REVIEW` as Route}
                className="text-body"
              >
                회원 열기
              </TextLink>
            ) : null
          }
        >
          <div className="px-card pb-4">
            <dl className="grid grid-cols-label-value gap-x-6 gap-y-2 text-body">
              <Fact label="회원 id">{reportedMember.userId}</Fact>
              {reportedMember.withdrawn ? <Fact label="상태">탈퇴한 회원</Fact> : null}
            </dl>
            {taken ? (
              <p className="mt-3 text-body text-fg-description">
                {measures.length ? '아래는 결정하기 전의 기록입니다. ' : ''}이번 조치는 회원의 제재
                이력에서 볼 수 있습니다.
              </p>
            ) : null}
          </div>
          {taken && !measures.length ? null : (
            <MeasureTable measures={measures} withdrawn={false} />
          )}
        </Card>
      ) : null}
      {canDecide && open ? (
        <Card id="report-decision" title="결정">
          <ReportDecisionForm
            detail={detail}
            pending={pending}
            onDecide={(decision, risky) => {
              setDialogFailure(null);
              if (risky) setConfirming(decision);
              else void decide(decision);
            }}
          />
        </Card>
      ) : null}
      {confirming && confirmed && confirmed.kind !== 'FEEDBACK' ? (
        <Overlay
          id="report-decision-confirm"
          variant="confirm"
          title={`${STEP_LABELS[confirmed.kind]} 확인`}
          description={
            reportedMember?.withdrawn
              ? `탈퇴한 회원입니다. ${STEP_LABELS[confirmed.kind]} 기록만 남기고 신고를 끝냅니다. 회원에게 알림과 메일은 가지 않습니다.`
              : `이 회원을 ${STEP_LABELS[confirmed.kind]}하고 신고를 끝냅니다. 지금 접속이 끝나고 로그인할 수 없게 됩니다. 회원에게 알림과 메일이 갑니다.`
          }
          busy={pending}
          onClose={() => setConfirming(null)}
          footer={
            <Button tone="danger-solid" disabled={pending} onClick={() => void decide(confirming)}>
              {pending ? '처리하는 중' : `${STEP_LABELS[confirmed.kind]}하기`}
            </Button>
          }
        >
          <p className="text-caption text-fg-description">
            결정하기 전에 passkey로 다시 확인합니다.
          </p>
          {dialogFailure ? (
            <Notice tone={dialogFailure.tone} role={dialogFailure.role}>
              {dialogFailure.text}
            </Notice>
          ) : null}
        </Overlay>
      ) : null}
    </>
  );
}
