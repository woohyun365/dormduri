import { Injectable } from '@nestjs/common';
import type { ReportOptionalActionResult, ReportProgressFilter } from '@repo/safety-contract';
import type { Prisma } from '@repo/database/client';
import type { ReportCaseEventType } from '@repo/database/enums';
import type { ReportListCursor } from '../queries/report-list.cursor.js';
import {
  CLOSED_REPORT_STATUSES,
  OPEN_REPORT_STATUSES,
} from '../policies/report-open-status.policy.js';
import { findRecordYears, koreanYearRange } from '../../queries/record-year.js';
import { PrismaService } from '#platform/database/prisma.service.js';

export const reportCaseRecordSelect = {
  id: true,
  reporterUserId: true,
  targetType: true,
  targetId: true,
  targetUserId: true,
  targetParticipantId: true,
  targetThreadId: true,
  targetMessageId: true,
  targetMatchRequestId: true,
  seasonId: true,
  reason: true,
  riskTier: true,
  status: true,
  detail: true,
  optionalBlockRequested: true,
  optionalBlockResult: true,
  falseReportDisclaimerAcceptedAt: true,
  targetSnapshot: true,
  receivedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type ReportCaseRecord = Prisma.ReportCaseGetPayload<{
  select: typeof reportCaseRecordSelect;
}>;

/** What the reporting member's list shows. It does not read the detail, the risk tier or the other operator columns. */
export const reportListRecordSelect = {
  id: true,
  targetType: true,
  reason: true,
  status: true,
  targetUserId: true,
  targetParticipantId: true,
  targetSnapshot: true,
  receivedAt: true,
  reviewStartedAt: true,
  closedAt: true,
  resolution: true,
} as const satisfies Prisma.ReportCaseSelect;

export type ReportListRecord = Prisma.ReportCaseGetPayload<{
  select: typeof reportListRecordSelect;
}>;

export const reportDetailRecordSelect = {
  ...reportListRecordSelect,
  seasonId: true,
  detail: true,
  optionalBlockResult: true,
} as const satisfies Prisma.ReportCaseSelect;

export type ReportDetailRecord = Prisma.ReportCaseGetPayload<{
  select: typeof reportDetailRecordSelect;
}>;

export type ReportRepositoryClient = Pick<
  Prisma.TransactionClient,
  'reportCase' | 'reportCaseEvent'
>;

@Injectable()
export class ReportRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findForReporter(input: {
    reporterUserId: string;
    cursor: ReportListCursor | null;
    limit: number;
    progress?: ReportProgressFilter;
    seasonId?: string;
    seasonScope?: 'OUTSIDE_SEASON';
    year?: number;
  }): Promise<ReportListRecord[]> {
    // The cursor and the filter outside seasons are both an OR, so they meet in one AND list.
    const conditions: Prisma.ReportCaseWhereInput[] = [];
    if (input.cursor) conditions.push(reportListCursorWhere(input.cursor));
    if (input.progress) conditions.push(reportProgressWhere(input.progress));
    if (input.seasonId) conditions.push({ seasonId: input.seasonId });
    if (input.year) conditions.push({ receivedAt: koreanYearRange(input.year) });
    if (input.seasonScope) conditions.push(await this.outsideSeasonWhere(input.reporterUserId));

    return this.prisma.reportCase.findMany({
      where: { reporterUserId: input.reporterUserId, AND: conditions },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: reportListRecordSelect,
    });
  }

  findOwnDetail(input: {
    reportCaseId: string;
    reporterUserId: string;
  }): Promise<ReportDetailRecord | null> {
    return this.prisma.reportCase.findFirst({
      where: { id: input.reportCaseId, reporterUserId: input.reporterUserId },
      select: reportDetailRecordSelect,
    });
  }

  /** Who made each report and what names its target. */
  findTargetsByIds(reportCaseIds: readonly string[]) {
    return this.prisma.reportCase.findMany({
      where: { id: { in: [...reportCaseIds] } },
      select: {
        id: true,
        reporterUserId: true,
        targetType: true,
        targetUserId: true,
        targetParticipantId: true,
        targetSnapshot: true,
      },
    });
  }

  /** Ended reports of one member per season id; null is a report without a season. */
  async countEndedBySeason(
    reporterUserId: string,
  ): Promise<Array<{ seasonId: string | null; count: number }>> {
    const groups = await this.prisma.reportCase.groupBy({
      by: ['seasonId'],
      where: { reporterUserId, ...reportProgressWhere('RESOLVED') },
      _count: { _all: true },
    });
    return groups.map((group) => ({ seasonId: group.seasonId, count: group._count._all }));
  }

  /** The years a member made a report in, latest first. */
  findYears(reporterUserId: string): Promise<number[]> {
    return findRecordYears(async (before) => {
      const latest = await this.prisma.reportCase.findFirst({
        where: { reporterUserId, receivedAt: { lt: before } },
        orderBy: { receivedAt: 'desc' },
        select: { receivedAt: true },
      });
      return latest && latest.receivedAt;
    });
  }

  async listRecentReceivedAts(input: {
    client: ReportRepositoryClient;
    reporterUserId: string;
    since: Date;
    limit: number;
  }): Promise<Date[]> {
    const reports = await input.client.reportCase.findMany({
      where: { reporterUserId: input.reporterUserId, receivedAt: { gt: input.since } },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: input.limit,
      select: { receivedAt: true },
    });
    return reports.map((report) => report.receivedAt);
  }

  findOpenCase(input: {
    client?: ReportRepositoryClient;
    reporterUserId: string;
    targetType: ReportCaseRecord['targetType'];
    targetId: string;
    reason: ReportCaseRecord['reason'];
  }): Promise<ReportCaseRecord | null> {
    const client = input.client ?? this.prisma;
    return client.reportCase.findFirst({
      where: {
        reporterUserId: input.reporterUserId,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        status: { in: [...OPEN_REPORT_STATUSES] },
      },
      select: reportCaseRecordSelect,
    });
  }

  create(input: {
    client: ReportRepositoryClient;
    reporterUserId: string;
    targetType: ReportCaseRecord['targetType'];
    targetId: string;
    targetUserId: string | null;
    targetParticipantId: string | null;
    targetThreadId: string | null;
    targetMessageId: string | null;
    targetMatchRequestId: string | null;
    seasonId: string | null;
    reason: ReportCaseRecord['reason'];
    riskTier: ReportCaseRecord['riskTier'];
    status: ReportCaseRecord['status'];
    detail: string | null;
    optionalBlockRequested: boolean;
    falseReportDisclaimerAcceptedAt: Date;
    targetSnapshot: Prisma.InputJsonValue;
    now: Date;
  }): Promise<ReportCaseRecord> {
    return input.client.reportCase.create({
      data: {
        reporterUserId: input.reporterUserId,
        targetType: input.targetType,
        targetId: input.targetId,
        targetUserId: input.targetUserId,
        targetParticipantId: input.targetParticipantId,
        targetThreadId: input.targetThreadId,
        targetMessageId: input.targetMessageId,
        targetMatchRequestId: input.targetMatchRequestId,
        seasonId: input.seasonId,
        reason: input.reason,
        riskTier: input.riskTier,
        status: input.status,
        detail: input.detail,
        optionalBlockRequested: input.optionalBlockRequested,
        falseReportDisclaimerAcceptedAt: input.falseReportDisclaimerAcceptedAt,
        targetSnapshot: input.targetSnapshot,
        receivedAt: input.now,
        createdAt: input.now,
        updatedAt: input.now,
      },
      select: reportCaseRecordSelect,
    });
  }

  updateOptionalBlockResult(input: {
    reportCaseId: string;
    result: ReportOptionalActionResult;
    now: Date;
    client?: ReportRepositoryClient;
  }): Promise<ReportCaseRecord> {
    const client = input.client ?? this.prisma;
    return client.reportCase.update({
      where: { id: input.reportCaseId },
      data: {
        optionalBlockResult: input.result,
        updatedAt: input.now,
      },
      select: reportCaseRecordSelect,
    });
  }

  appendEvent(input: {
    client: ReportRepositoryClient;
    reportCaseId: string;
    actorUserId: string | null;
    actorType?: 'USER' | 'SYSTEM';
    eventType: ReportCaseEventType;
    metadata?: Prisma.InputJsonValue;
    now: Date;
  }): Promise<void> {
    return input.client.reportCaseEvent
      .create({
        data: {
          reportCaseId: input.reportCaseId,
          actorUserId: input.actorUserId,
          actorType: input.actorType ?? (input.actorUserId ? 'USER' : 'SYSTEM'),
          eventType: input.eventType,
          metadata: input.metadata ?? undefined,
          occurredAt: input.now,
          createdAt: input.now,
        },
        select: { id: true },
      })
      .then(() => undefined);
  }

  // Outside seasons is a report without a season or one whose season row is gone: ReportCase.seasonId is no foreign key.
  // The record summary puts the same two in its line outside seasons.
  private async outsideSeasonWhere(reporterUserId: string): Promise<Prisma.ReportCaseWhereInput> {
    const groups = await this.prisma.reportCase.groupBy({
      by: ['seasonId'],
      where: { reporterUserId },
    });
    const seasonIds = groups.flatMap(({ seasonId }) => (seasonId === null ? [] : [seasonId]));
    const seasons = await this.prisma.season.findMany({
      where: { id: { in: seasonIds } },
      select: { id: true },
    });
    return { OR: [{ seasonId: null }, { seasonId: { notIn: seasons.map(({ id }) => id) } }] };
  }
}

function reportProgressWhere(progress: ReportProgressFilter): Prisma.ReportCaseWhereInput {
  return {
    status: { in: progress === 'OPEN' ? [...OPEN_REPORT_STATUSES] : [...CLOSED_REPORT_STATUSES] },
  };
}

function reportListCursorWhere(cursor: ReportListCursor): Prisma.ReportCaseWhereInput {
  return {
    OR: [
      { receivedAt: { lt: cursor.receivedAt } },
      { receivedAt: cursor.receivedAt, id: { lt: cursor.id } },
    ],
  };
}
