import { Injectable } from '@nestjs/common';
import {
  reportOptionalActionResultSchema,
  type CreateReportResponse,
  type ReportDetailResponse,
  type ReportListItem,
  type ReportListResponse,
  type ReportOptionalActionResult,
  type ReportTargetPerson,
} from '@repo/safety-contract';
import { toReportMemberOutcome, toReportMemberStatus } from '@repo/safety-util';
import {
  toMemberAppealTicket,
  type MemberAppealRecord,
} from '../../queries/member-appeal.query.js';
import type { RecordSeason } from '../../queries/record-season.query.js';
import { encodeReportListCursor } from '../queries/report-list.cursor.js';
import type { ReportTargetName } from '../queries/report-target-name.query.js';
import type {
  ReportCaseRecord,
  ReportDetailRecord,
  ReportListRecord,
} from '../repositories/report.repository.js';

@Injectable()
export class ReportPresenter {
  toCreateResponse(input: {
    report: ReportCaseRecord;
    received: boolean;
    optionalActionResult: ReportOptionalActionResult | null;
  }): CreateReportResponse {
    return {
      report: {
        id: input.report.id,
        targetType: input.report.targetType,
        reason: input.report.reason,
        receivedAt: input.report.receivedAt.toISOString(),
        status: 'RECEIVED',
      },
      received: input.received,
      optionalActionResult: input.optionalActionResult,
    };
  }

  toListResponse(input: {
    records: readonly ReportListRecord[];
    targetNames: ReadonlyMap<string, ReportTargetName>;
    limit: number;
  }): ReportListResponse {
    const pageRecords = input.records.slice(0, input.limit);
    const hasNextPage = input.records.length > input.limit;
    const lastRecord = pageRecords.at(-1);

    return {
      items: pageRecords.map((record) => toReportStage(record, input.targetNames.get(record.id))),
      pageInfo: {
        hasNextPage,
        nextCursor:
          hasNextPage && lastRecord
            ? encodeReportListCursor({ id: lastRecord.id, receivedAt: lastRecord.receivedAt })
            : null,
      },
    };
  }

  toDetailResponse(input: {
    record: ReportDetailRecord;
    targetName: ReportTargetName | undefined;
    season: RecordSeason | null;
    appeal: MemberAppealRecord | null;
  }): ReportDetailResponse {
    const { record, targetName, season, appeal } = input;
    return {
      report: {
        ...toReportStage(record, targetName),
        submission: {
          detail: record.detail,
          optionalActionResult: readOptionalActionResult(record.optionalBlockResult),
          seasonId: season?.id ?? null,
          seasonLabel: season?.label ?? null,
        },
        appeal: toMemberAppealTicket(appeal),
      },
    };
  }
}

// What a list row and the detail share: what was reported and how far the review is.
function toReportStage(record: ReportListRecord, targetName: ReportTargetName | undefined) {
  return {
    id: record.id,
    targetType: record.targetType,
    ...toReportTargetPerson(targetName),
    reason: record.reason,
    receivedAt: record.receivedAt.toISOString(),
    status: toReportMemberStatus(record.status),
    reviewStartedAt: record.reviewStartedAt?.toISOString() ?? null,
    closedAt: record.closedAt?.toISOString() ?? null,
    outcome: toReportMemberOutcome(record.resolution),
  } satisfies ReportListItem;
}

function readOptionalActionResult(value: unknown): ReportOptionalActionResult | null {
  const parsed = reportOptionalActionResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Whom a report is about, wherever the member who made it sees it; the page puts the words around the nickname. */
export const toReportTargetPerson = (name: ReportTargetName | undefined): ReportTargetPerson =>
  name?.withdrawn
    ? { targetNickname: null, targetWithdrawn: true }
    : { targetNickname: name?.nickname ?? null, targetWithdrawn: false };
