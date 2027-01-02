import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import type { EnforcementNoticeStatus } from '@repo/safety-contract';
import {
  RESTRICTING_SANCTION_KINDS,
  parseEnforcementNoticeId,
  type EnforcementRecordType,
} from '@repo/safety-util';
import { PrismaService } from '#platform/database/prisma.service.js';
import { findRecordYears, koreanYearRange, latestYearsFirst } from '../../queries/record-year.js';
import type { EnforcementNoticeListCursor } from '../queries/enforcement-notice-list.cursor.js';

const sanctionNoticeSelect = {
  id: true,
  kind: true,
  reason: true,
  seasonId: true,
  startsAt: true,
  endsAt: true,
  revokedAt: true,
  replacedBySanctionId: true,
  createdAt: true,
} as const satisfies Prisma.SanctionSelect;

const contentMeasureNoticeSelect = {
  id: true,
  targetType: true,
  status: true,
  reason: true,
  seasonId: true,
  hiddenAt: true,
  closedAt: true,
  createdAt: true,
} as const satisfies Prisma.ContentMeasureSelect;

type SanctionRow = Prisma.SanctionGetPayload<{ select: typeof sanctionNoticeSelect }>;
type ContentMeasureRow = Prisma.ContentMeasureGetPayload<{
  select: typeof contentMeasureNoticeSelect;
}>;

/** One row of either ledger, named by the ledger it comes from. */
export type EnforcementNoticeRecord =
  ({ type: 'sanction' } & SanctionRow) | ({ type: 'content-measure' } & ContentMeasureRow);

/** A record with the operator audit event it came from, which stays out of what the member reads. */
export type AuditedEnforcementNoticeRecord = EnforcementNoticeRecord & {
  readonly operatorAuditEventId: string;
};

const audited = { operatorAuditEventId: true } as const;

/** Reads the notices of a member from the two ledgers, sanctions and content measures. It never writes one. */
@Injectable()
export class EnforcementNoticeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** One page and one row more, latest first. Each ledger gives at most that many, so the merge misses none. */
  async findForUser(input: {
    userId: string;
    cursor: EnforcementNoticeListCursor | null;
    limit: number;
    now: Date;
    status?: EnforcementNoticeStatus;
    seasonId?: string;
    seasonScope?: 'OUTSIDE_SEASON';
    /** Of the day a notice says the measure began. */
    year?: number;
  }): Promise<EnforcementNoticeRecord[]> {
    const { userId, cursor, status, now } = input;
    const season = input.seasonScope
      ? await this.outsideSeasonWhere(userId)
      : input.seasonId
        ? { seasonId: input.seasonId }
        : {};
    const began = input.year ? koreanYearRange(input.year) : undefined;
    const orderBy = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const take = input.limit + 1;

    // The cursor and the filters each hold an OR or a NOT, so they meet in one AND list.
    const [sanctions, measures] = await Promise.all([
      this.prisma.sanction.findMany({
        where: {
          targetUserId: userId,
          startsAt: began,
          AND: [
            season,
            cursor ? cursorWhere('sanction', cursor) : {},
            status ? sanctionStatusWhere(status, now) : {},
          ],
        },
        orderBy,
        take,
        select: sanctionNoticeSelect,
      }),
      this.prisma.contentMeasure.findMany({
        where: {
          targetUserId: userId,
          hiddenAt: began,
          AND: [
            season,
            cursor ? cursorWhere('content-measure', cursor) : {},
            status ? contentMeasureStatusWhere(status) : {},
          ],
        },
        orderBy,
        take,
        select: contentMeasureNoticeSelect,
      }),
    ]);
    return mergeLatestFirst(sanctions.map(asSanction), measures.map(asContentMeasure)).slice(
      0,
      take,
    );
  }

  async findOwnByNoticeId(input: {
    enforcementNoticeId: string;
    userId: string;
  }): Promise<AuditedEnforcementNoticeRecord | null> {
    const ref = parseEnforcementNoticeId(input.enforcementNoticeId);
    if (!ref) return null;
    const where = { id: ref.recordId, targetUserId: input.userId };

    if (ref.type === 'sanction') {
      const row = await this.prisma.sanction.findFirst({
        where,
        select: { ...sanctionNoticeSelect, ...audited },
      });
      return row && { type: 'sanction', ...row };
    }
    const row = await this.prisma.contentMeasure.findFirst({
      where,
      select: { ...contentMeasureNoticeSelect, ...audited },
    });
    return row && { type: 'content-measure', ...row };
  }

  /** Ended notices of one member per season and ledger, the rows the list gives for ENDED; null has no season. */
  async countEndedBySeason(
    userId: string,
  ): Promise<Array<{ seasonId: string | null; count: number }>> {
    const now = await this.prisma.getDatabaseNow();
    const [sanctions, measures] = await Promise.all([
      this.prisma.sanction.groupBy({
        by: ['seasonId'],
        where: { targetUserId: userId, AND: [sanctionStatusWhere('ENDED', now)] },
        _count: { _all: true },
      }),
      this.prisma.contentMeasure.groupBy({
        by: ['seasonId'],
        where: { targetUserId: userId, AND: [contentMeasureStatusWhere('ENDED')] },
        _count: { _all: true },
      }),
    ]);
    return [...sanctions, ...measures].map((group) => ({
      seasonId: group.seasonId,
      count: group._count._all,
    }));
  }

  /** The years a measure on the member began in, latest first. */
  async findYears(userId: string): Promise<number[]> {
    const years = await Promise.all([
      findRecordYears(async (before) => {
        const latest = await this.prisma.sanction.findFirst({
          where: { targetUserId: userId, startsAt: { lt: before } },
          orderBy: { startsAt: 'desc' },
          select: { startsAt: true },
        });
        return latest && latest.startsAt;
      }),
      findRecordYears(async (before) => {
        const latest = await this.prisma.contentMeasure.findFirst({
          where: { targetUserId: userId, hiddenAt: { lt: before } },
          orderBy: { hiddenAt: 'desc' },
          select: { hiddenAt: true },
        });
        return latest && latest.hiddenAt;
      }),
    ]);
    return latestYearsFirst(years);
  }

  /** The records outside seasons, as the summary puts them: no season id, or one whose season row is gone. */
  private async outsideSeasonWhere(userId: string) {
    const ofMember = { by: ['seasonId' as const], where: { targetUserId: userId } };
    const groups = await Promise.all([
      this.prisma.sanction.groupBy(ofMember),
      this.prisma.contentMeasure.groupBy(ofMember),
    ]);
    const seasonIds = groups
      .flat()
      .flatMap(({ seasonId }) => (seasonId === null ? [] : [seasonId]));
    const seasons = await this.prisma.season.findMany({
      where: { id: { in: seasonIds } },
      select: { id: true },
    });
    return { OR: [{ seasonId: null }, { seasonId: { notIn: seasons.map(({ id }) => id) } }] };
  }
}

function asSanction(row: SanctionRow): EnforcementNoticeRecord {
  return { type: 'sanction', ...row };
}

function asContentMeasure(row: ContentMeasureRow): EnforcementNoticeRecord {
  return { type: 'content-measure', ...row };
}

// The same rule as sanctionNoticeStatus of @repo/safety-util, asked of the database.
function sanctionStatusWhere(
  status: EnforcementNoticeStatus,
  now: Date,
): Prisma.SanctionWhereInput {
  const active = {
    kind: { in: [...RESTRICTING_SANCTION_KINDS] },
    revokedAt: null,
    OR: [{ endsAt: null }, { endsAt: { gt: now } }],
  } satisfies Prisma.SanctionWhereInput;
  return status === 'ACTIVE' ? active : { NOT: active };
}

function contentMeasureStatusWhere(
  status: EnforcementNoticeStatus,
): Prisma.ContentMeasureWhereInput {
  return { status: status === 'ACTIVE' ? 'HIDDEN' : { not: 'HIDDEN' } };
}

// Rows of one moment are ordered by notice id, latest first, and "sanction." sorts after "content-measure.".
// So all sanctions of a moment come before its content measures.
function cursorWhere(ledger: EnforcementRecordType, cursor: EnforcementNoticeListCursor) {
  const earlier = { createdAt: { lt: cursor.createdAt } };
  if (ledger === cursor.record.type) {
    return {
      OR: [earlier, { createdAt: cursor.createdAt, id: { lt: cursor.record.recordId } }],
    };
  }
  return ledger === 'content-measure' ? { createdAt: { lte: cursor.createdAt } } : earlier;
}

function mergeLatestFirst(
  sanctions: readonly EnforcementNoticeRecord[],
  measures: readonly EnforcementNoticeRecord[],
): EnforcementNoticeRecord[] {
  // Array sort is stable, so each ledger keeps its order and sanctions stay first within one moment.
  return [...sanctions, ...measures].sort(
    (left, right) => right.createdAt.getTime() - left.createdAt.getTime(),
  );
}
