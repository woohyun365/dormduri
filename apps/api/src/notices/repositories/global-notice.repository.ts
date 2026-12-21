import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import {
  GLOBAL_NOTICE_BANNER_LIMIT,
  type ListGlobalNoticesQuery,
  type NoticeSeverity,
} from '@repo/shared/notices';
import { PrismaService } from '../../platform/database/prisma.service.js';

const globalNoticeSelect = {
  id: true,
  title: true,
  summary: true,
  body: true,
  severity: true,
  publishedAt: true,
  expiresAt: true,
  maintenanceStartsAt: true,
  maintenanceEndsAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.GlobalNoticeSelect;

type GlobalNoticePersistenceRow = Prisma.GlobalNoticeGetPayload<{
  select: typeof globalNoticeSelect;
}>;

export type GlobalNoticeRecord = Readonly<
  Omit<GlobalNoticePersistenceRow, 'publishedAt'> & { publishedAt: Date }
>;

export type GlobalNoticeCursorBoundary = Readonly<{
  publishedAt: Date;
  noticeId: string;
}>;

/** The band shows every severity but INFO; the notice window picks the CRITICAL ones out of the same answer. */
const BANNER_SEVERITIES: NoticeSeverity[] = ['CRITICAL', 'MAINTENANCE', 'WARNING'];

@Injectable()
export class GlobalNoticeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listPublished(input: {
    query: ListGlobalNoticesQuery;
    after?: GlobalNoticeCursorBoundary;
  }): Promise<GlobalNoticeRecord[]> {
    const now = await this.prisma.getDatabaseNow();
    const rows = await this.prisma.globalNotice.findMany({
      where: buildPublishedNoticeWhere({
        now,
        severity: input.query.severity ?? null,
        after: input.after,
      }),
      select: globalNoticeSelect,
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      take: input.query.limit + 1,
    });

    return rows.map(toPublishedNoticeRecord);
  }

  /** The most urgent notices first, the newest first within a severity. */
  async listBanner(): Promise<GlobalNoticeRecord[]> {
    const now = await this.prisma.getDatabaseNow();
    const rows = await this.prisma.globalNotice.findMany({
      where: { AND: [buildPublishedNoticeWhere({ now }), { severity: { in: BANNER_SEVERITIES } }] },
      select: globalNoticeSelect,
      orderBy: [{ severity: 'desc' }, { publishedAt: 'desc' }, { id: 'desc' }],
      take: GLOBAL_NOTICE_BANNER_LIMIT,
    });

    return rows.map(toPublishedNoticeRecord);
  }

  async findPublishedById(noticeId: string): Promise<GlobalNoticeRecord | null> {
    const now = await this.prisma.getDatabaseNow();
    const row = await this.prisma.globalNotice.findFirst({
      where: {
        id: noticeId,
        AND: [buildPublishedNoticeWhere({ now })],
      },
      select: globalNoticeSelect,
    });

    return row ? toPublishedNoticeRecord(row) : null;
  }

  getDatabaseNow(): Promise<Date> {
    return this.prisma.getDatabaseNow();
  }

  /** When the next published notice after `after` starts or ends, if one does by `until`. */
  async findNextChange(input: { after: Date; until: Date }): Promise<Date | null> {
    const soon = { gt: input.after, lte: input.until };
    const rows = await this.prisma.globalNotice.findMany({
      where: { status: 'PUBLISHED', OR: [{ publishedAt: soon }, { expiresAt: soon }] },
      select: { publishedAt: true, expiresAt: true },
    });
    const changes = rows
      .flatMap((row) => [row.publishedAt, row.expiresAt])
      .filter((time) => time !== null && time > input.after);
    return changes.reduce<Date | null>(
      (first, time) => (first === null || (time !== null && time < first) ? time : first),
      null,
    );
  }
}

/** What members see: published, started, and not ended yet. */
export function buildPublishedNoticeWhere(input: {
  now: Date;
  severity?: NoticeSeverity | null;
  after?: GlobalNoticeCursorBoundary;
}): Prisma.GlobalNoticeWhereInput {
  const conditions: Prisma.GlobalNoticeWhereInput[] = [
    { status: 'PUBLISHED', publishedAt: { lte: input.now } },
    { OR: [{ expiresAt: null }, { expiresAt: { gt: input.now } }] },
  ];

  if (input.severity) {
    conditions.push({ severity: input.severity });
  }

  if (input.after) {
    conditions.push({
      OR: [
        { publishedAt: { lt: input.after.publishedAt } },
        {
          publishedAt: input.after.publishedAt,
          id: { lt: input.after.noticeId },
        },
      ],
    });
  }

  return { AND: conditions };
}

function toPublishedNoticeRecord(row: GlobalNoticePersistenceRow): GlobalNoticeRecord {
  if (!row.publishedAt) {
    throw new Error('Published global notice row must include publishedAt.');
  }

  return {
    ...row,
    publishedAt: row.publishedAt,
  };
}
