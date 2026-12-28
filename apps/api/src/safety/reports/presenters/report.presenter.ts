import { Injectable } from '@nestjs/common';
import {
  reportOptionalActionResultSchema,
  type CreateReportResponse,
  type ReportDetailResponse,
  type ReportListItem,
  type ReportListResponse,
  type ReportOptionalActionResult,
} from '@repo/safety-contract';
import { toReportMemberOutcome, toReportMemberStatus } from '@repo/safety-util';
import {
  toMemberAppealTicket,
  type MemberAppealRecord,
} from '../../queries/member-appeal.query.js';
import type { RecordSeason } from '../../queries/record-season.query.js';
import { DEIDENTIFIED_USER_DISPLAY_NAME } from '#compliance/privacy/deidentification/deidentified-display.policy.js';
import { encodeReportListCursor } from '../queries/report-list.cursor.js';
import type { ReportTargetName } from '../queries/report-target-name.query.js';
import type {
  ReportCaseRecord,
  ReportDetailRecord,
  ReportListRecord,
} from '../repositories/report.repository.js';

const reportTargetFallbackLabels: Record<ReportCaseRecord['targetType'], string> = {
  PROFILE: '신고한 사용자',
  MATCH_REQUEST: '매칭 요청 상대',
  CHAT_THREAD: '대화 상대',
  CHAT_MESSAGE: '채팅 메시지 상대',
  SUPPORT_TICKET: '문의 대상',
};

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
    targetLabel: toReportTargetLabel(record.targetType, targetName),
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

/** What a report calls the one it is about, wherever the member who made it sees it. */
export function toReportTargetLabel(
  targetType: ReportListRecord['targetType'],
  name: ReportTargetName | undefined,
): string {
  if (name?.withdrawn) return DEIDENTIFIED_USER_DISPLAY_NAME;
  if (!name?.nickname) return reportTargetFallbackLabels[targetType];
  const nickname = name.nickname.slice(0, 78);
  return nickname.endsWith('님') ? nickname : `${nickname}님`;
}
