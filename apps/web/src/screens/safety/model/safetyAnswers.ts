import type {
  EnforcementActionType,
  EnforcementNotice,
  EnforcementNoticeDetail,
  MemberAppealTicket,
  ReportDetail as ReportAnswer,
  ReportListItem,
  ReportSubmission,
} from '@repo/safety-contract';
import type { BlockListItem } from '@repo/shared/social-safety/block';
import { formatDay, formatListDay, formatPeriod } from '../../ui/model/seoulTime';
import type { MeasureAppealKind } from '../../ui/model/servicePaths';
import {
  formatBlockDate,
  type AppealLink,
  type BlockRow,
  type MeasureDetail,
  type MeasureRow,
  type ReportDetail,
  type ReportRow,
} from './safetyRows';

export function toReportRow(
  report: Pick<
    ReportListItem,
    'id' | 'targetType' | 'targetNickname' | 'targetWithdrawn' | 'reason' | 'receivedAt' | 'status'
  >,
  now: Date,
): ReportRow {
  return {
    id: report.id,
    targetType: report.targetType,
    targetNickname: report.targetNickname,
    targetWithdrawn: report.targetWithdrawn,
    reason: report.reason,
    receivedAt: formatListDay(report.receivedAt, now),
    stage: report.status,
  };
}

export function toMeasureRow(notice: EnforcementNotice, now: Date): MeasureRow {
  return {
    id: notice.id,
    action: notice.actionType,
    reason: notice.reasonCategory,
    ...(notice.effectiveUntil
      ? formatPeriod(notice.effectiveFrom, notice.effectiveUntil, now, 'list')
      : { start: formatListDay(notice.effectiveFrom, now), end: null }),
    active: notice.status === 'ACTIVE',
    closure: notice.closure,
  };
}

const toAppealLink = (appeal: MemberAppealTicket | null, now: Date): AppealLink | null =>
  appeal && {
    inquiryId: appeal.id,
    status: appeal.status,
    sentAt: formatDay(appeal.submittedAt, now),
  };

function toMeasureAppealLink(
  appeal: EnforcementNoticeDetail['appeal'],
  now: Date,
): AppealLink | null {
  const link = toAppealLink(appeal, now);
  return link && appeal?.appealDecision
    ? { ...link, decision: appeal.appealDecision.outcome }
    : link;
}

// A block asked for but skipped (nobody to block) was not done either.
function blockOf({ optionalActionResult }: ReportSubmission): ReportDetail['block'] {
  if (optionalActionResult === null) return 'none';
  return optionalActionResult.status === 'SUCCEEDED' ? 'done' : 'failed';
}

/** GET /api/reports/:id as the report's page draws it. */
export function toReportDetail(report: ReportAnswer, now: Date): ReportDetail {
  const { submission, reviewStartedAt, closedAt } = report;
  const row = toReportRow(report, now);
  return {
    ...row,
    receivedAt: formatDay(report.receivedAt, now),
    season: submission.seasonLabel,
    // The contract takes an empty text for a report without words.
    detail: submission.detail || null,
    block: blockOf(submission),
    // Three of them share a phone's line.
    stages: {
      RECEIVED: row.receivedAt,
      IN_REVIEW: reviewStartedAt && formatListDay(reviewStartedAt, now),
      RESOLVED: closedAt && formatListDay(closedAt, now),
    },
    result: report.outcome,
    appeal: toAppealLink(report.appeal, now),
  };
}

/** GET /api/enforcements/:id as the measure's page draws it. */
export function toMeasureDetail(notice: EnforcementNoticeDetail, now: Date): MeasureDetail {
  return {
    ...toMeasureRow(notice, now),
    ...(notice.effectiveUntil
      ? formatPeriod(notice.effectiveFrom, notice.effectiveUntil, now, 'page')
      : { start: formatDay(notice.effectiveFrom, now), end: null }),
    scope: notice.scope,
    season: notice.seasonLabel,
    basis: notice.policyBasis,
    appeal: toMeasureAppealLink(notice.appeal, now),
    ...(notice.fromAppealDecision ? { fromAppeal: true as const } : {}),
  };
}

/**
 * The appeal kind of a measure (docs/policies/incident-enforcement.md): hidden content and a replaced nickname are
 * temporary restrictions, everything else a sanction. The measure's page finds only the appeals of these two kinds.
 */
export const measureAppealKind = (action: EnforcementActionType): MeasureAppealKind =>
  action === 'CONTENT_HIDDEN' || action === 'NICKNAME_REPLACED'
    ? 'TEMPORARY_RESTRICTION'
    : 'SANCTION';

/** One item of GET /api/blocks as its card. */
export const toBlockRow = (block: BlockListItem): BlockRow => ({
  id: block.id,
  displayName: block.displayName,
  blockedAt: formatBlockDate(block.blockedAt),
  note: block.note || null,
});
