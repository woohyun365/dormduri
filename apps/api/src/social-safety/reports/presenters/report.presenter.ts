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
import type { RecordSeason } from '../../queries/record-season.query.js';
import { encodeReportListCursor } from '../queries/report-list.cursor.js';
import type { ReportAppealRecord } from '../repositories/report-appeal.repository.js';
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
    limit: number;
  }): ReportListResponse {
    const pageRecords = input.records.slice(0, input.limit);
    const hasNextPage = input.records.length > input.limit;
    const lastRecord = pageRecords.at(-1);

    return {
      items: pageRecords.map(toReportStage),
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
    season: RecordSeason | null;
    appeal: ReportAppealRecord | null;
  }): ReportDetailResponse {
    const { record, season, appeal } = input;
    return {
      report: {
        ...toReportStage(record),
        submission: {
          detail: record.detail,
          evidenceAttachmentCount: Array.isArray(record.evidenceAttachmentIds)
            ? record.evidenceAttachmentIds.length
            : 0,
          optionalActionResult: readOptionalActionResult(record.optionalBlockResult),
          seasonId: season?.id ?? null,
          seasonLabel: season?.label ?? null,
        },
        appeal: appeal
          ? { id: appeal.id, status: appeal.status, submittedAt: appeal.createdAt.toISOString() }
          : null,
      },
    };
  }
}

// What a list row and the detail share: what was reported and how far the review is.
function toReportStage(record: ReportListRecord) {
  return {
    id: record.id,
    targetType: record.targetType,
    targetLabel: resolveTargetLabel(record),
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

function resolveTargetLabel(record: ReportListRecord): string {
  const displayName = readSnapshotDisplayName(record.targetSnapshot);
  if (displayName) return displayName.endsWith('님') ? displayName : `${displayName}님`;
  return reportTargetFallbackLabels[record.targetType];
}

function readSnapshotDisplayName(snapshot: unknown): string | null {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const value = (snapshot as { targetDisplayName?: unknown }).targetDisplayName;
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized.length > 0 ? normalized.slice(0, 78) : null;
}
