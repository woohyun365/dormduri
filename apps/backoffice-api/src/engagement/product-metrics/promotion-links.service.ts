import type { PromotionLink as PromotionLinkRow } from '@repo/database/client';
import type { AdminAuditAction } from '@repo/database/enums';
import {
  promotionLinkSchema,
  type CreatePromotionLinkRequest,
  type ProductMetricName,
  type PromotionLink,
  type PromotionLinkListResponse,
  type PromotionLinkResponse,
} from '@repo/product-metrics-contract';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { isUniqueConstraintError } from '#platform/database/prisma-error.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { Clock } from '#platform/time/clock.js';
import { readCountedPeriods } from './counted-periods.js';
import { koreanDayOf, koreanToday } from './korean-day.js';
import { endedDaysSince, isWholeDay } from './report-plan-policy.js';

interface Asker {
  readonly session: AdminRequestSession;
  readonly requestId: string;
}

const VISITED: ProductMetricName = 'visited';
const SIGNED_UP: ProductMetricName = 'signed_up';

/**
 * Promotion links (README §19). A link is found by its three tags, so they are taken once and for all: a link is ended,
 * never changed or deleted, and what arrives with an ended one still counts. Both writes go through `change`.
 */
export class PromotionLinksService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly clock: Clock,
  ) {}

  /**
   * Newest first, with the sums of the ended days since the oldest link that were counted whole, as in the report. The list
   * has no pages: an operator makes every link by hand.
   */
  async list(): Promise<PromotionLinkListResponse> {
    const [rows, counted] = await Promise.all([
      this.prisma.promotionLink.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      readCountedPeriods(this.prisma),
    ]);
    const oldest = rows.at(-1);
    if (oldest === undefined) return { daysNotCounted: 0, links: [] };
    const ended = endedDaysSince(koreanDayOf(oldest.createdAt), koreanToday(this.clock), counted);
    const days = ended.filter((day) => isWholeDay(day, counted));
    const sums = await this.prisma.productMetricCount.groupBy({
      by: ['metric', 'value'],
      where: {
        axis: 'LINK',
        metric: { in: [VISITED, SIGNED_UP] },
        startsOn: { in: days.map((day) => new Date(day)) },
      },
      _sum: { count: true },
    });
    const sumOf = (metric: ProductMetricName, linkId: string) =>
      sums.find((sum) => sum.metric === metric && sum.value === linkId)?._sum.count ?? 0;
    return {
      daysNotCounted: ended.length - days.length,
      links: rows.map((row) => ({
        link: serializeLink(row),
        visited: sumOf(VISITED, row.id),
        signedUp: sumOf(SIGNED_UP, row.id),
      })),
    };
  }

  /** `conflict` when a link has these tags already, an ended one too: its visits are told apart by nothing else. */
  async create(
    asker: Asker,
    { name, channel, page, tags }: CreatePromotionLinkRequest,
  ): Promise<PromotionLinkResponse> {
    try {
      return await this.change(asker, 'PROMOTION_LINK_CREATE', (tx, now) =>
        tx.promotionLink.create({
          data: {
            name,
            channel,
            page,
            utmSource: tags.source,
            utmMedium: tags.medium,
            utmCampaign: tags.campaign,
            createdAt: now,
          },
        }),
      );
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      throw new BackofficeApiError('conflict', 'a promotion link has these tags already');
    }
  }

  end(asker: Asker, linkId: string): Promise<PromotionLinkResponse> {
    return this.change(asker, 'PROMOTION_LINK_END', async (tx, now) => {
      const ended = await tx.promotionLink.updateMany({
        where: { id: linkId, endedAt: null },
        data: { endedAt: now },
      });
      const row = await tx.promotionLink.findUnique({ where: { id: linkId } });
      if (!row) throw new BackofficeApiError('not_found');
      if (ended.count !== 1) {
        throw new BackofficeApiError('conflict', 'the promotion link was ended already');
      }
      return row;
    });
  }

  /** One transaction: its database clock is the time of the write, and its audit row stands or falls with it. */
  private async change(
    { session, requestId }: Asker,
    action: AdminAuditAction,
    write: (tx: BackofficeTransaction, now: Date) => Promise<PromotionLinkRow>,
  ): Promise<PromotionLinkResponse> {
    const row = await this.prisma.$transaction(async (tx) => {
      const written = await write(tx, await transactionNow(tx));
      await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action,
        targetType: 'PROMOTION_LINK',
        targetId: written.id,
        result: 'SUCCEEDED',
        metadata: { channel: written.channel, page: written.page },
      });
      return written;
    });
    return { link: serializeLink(row) };
  }
}

function serializeLink(row: PromotionLinkRow): PromotionLink {
  return promotionLinkSchema.parse({
    id: row.id,
    name: row.name,
    channel: row.channel,
    page: row.page,
    tags: { source: row.utmSource, medium: row.utmMedium, campaign: row.utmCampaign },
    createdAt: row.createdAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
  });
}
