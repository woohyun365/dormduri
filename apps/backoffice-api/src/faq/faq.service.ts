import { randomUUID } from 'node:crypto';
import type { AdminAuditAction, SupportFaqSurface } from '@repo/database/enums';
import type {
  BackofficeFaqArticleCreateRequest,
  BackofficeFaqArticleDetailResponse,
  BackofficeFaqArticleListQuery,
  BackofficeFaqArticleListResponse,
  BackofficeFaqArticleUpdateRequest,
  BackofficeFaqPublicationRequest,
  BackofficeSupportInquiryStatsQuery,
  BackofficeSupportInquiryStatsResponse,
} from '@repo/shared/backoffice';
import { supportTicketCategorySchema } from '@repo/shared/support';
import { adminActor, type AdminAuditWriter } from '../audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import {
  FAQ_DETAIL_SELECT,
  FAQ_SELECT,
  inShownOrder,
  serializeFaq,
  serializeFaqDetail,
  type FaqDetailRow,
} from './faq-records.js';

const DAY_MS = 24 * 60 * 60_000;

/** One write to an article: who asks, which article as the operator read it, and the state it is allowed in. */
interface FaqChange {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly articleId: string;
  readonly expectedUpdatedAt: string;
  readonly action: AdminAuditAction;
  readonly published: boolean;
}

/**
 * FAQ articles: drafts, publication and the inquiry counts beside them (README §12). A published article has no separate
 * draft, so a change to one is what members read. Each write changes the article only in the state and at the
 * `updatedAt` the operator read, and appends its audit row in the same transaction; the loser of two concurrent writes
 * gets `conflict` and leaves no audit row.
 */
export class FaqService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
  ) {}

  /** Every article in one answer: the list has no pages. */
  async list(query: BackofficeFaqArticleListQuery): Promise<BackofficeFaqArticleListResponse> {
    const rows = await this.prisma.supportFaqArticle.findMany({
      where: {
        ...(query.category ? { category: query.category } : {}),
        ...(query.published === undefined ? {} : { published: query.published }),
        ...(query.surface ? { placements: { some: { surface: query.surface } } } : {}),
      },
      select: FAQ_SELECT,
    });
    return { articles: inShownOrder(rows, query.surface).map(serializeFaq) };
  }

  async detail(articleId: string): Promise<BackofficeFaqArticleDetailResponse> {
    return serializeFaqDetail(await findArticle(this.prisma, articleId));
  }

  async create(
    session: AdminRequestSession,
    input: BackofficeFaqArticleCreateRequest,
    requestId: string,
  ): Promise<BackofficeFaqArticleDetailResponse> {
    const row = await this.prisma.$transaction(async (tx) => {
      const now = await transactionNow(tx);
      const created = await tx.supportFaqArticle.create({
        data: {
          id: randomUUID(),
          category: input.category,
          question: input.question,
          answer: input.answer,
          published: false,
          createdAt: now,
          updatedAt: now,
          placements: { create: input.placements.map((placement) => ({ ...placement })) },
        },
        select: FAQ_DETAIL_SELECT,
      });
      await this.record(tx, { session, requestId, action: 'FAQ_DRAFT_CREATE' }, created);
      return created;
    });
    return serializeFaqDetail(row);
  }

  /** An article members do not read: a new one, or one taken down. */
  updateDraft(
    session: AdminRequestSession,
    articleId: string,
    input: BackofficeFaqArticleUpdateRequest,
    requestId: string,
  ): Promise<BackofficeFaqArticleDetailResponse> {
    return this.replaceContent(session, articleId, input, requestId, false);
  }

  /** An article members read now: the change is public within the member API's cache time. */
  updatePublished(
    session: AdminRequestSession,
    articleId: string,
    input: BackofficeFaqArticleUpdateRequest,
    requestId: string,
  ): Promise<BackofficeFaqArticleDetailResponse> {
    return this.replaceContent(session, articleId, input, requestId, true);
  }

  /** Publishes a draft or takes a published article down; a taken down article is a draft again. */
  setPublication(
    session: AdminRequestSession,
    articleId: string,
    input: BackofficeFaqPublicationRequest,
    requestId: string,
  ): Promise<BackofficeFaqArticleDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        articleId,
        expectedUpdatedAt: input.expectedUpdatedAt,
        action: input.published ? 'FAQ_PUBLISH' : 'FAQ_WITHDRAW',
        published: !input.published,
      },
      { published: input.published },
    );
  }

  /** Counts only: it reads the category, the creation time and the source article of tickets, and nothing of a member. */
  async inquiryStats({
    days,
  }: BackofficeSupportInquiryStatsQuery): Promise<BackofficeSupportInquiryStatsResponse> {
    return this.prisma.$transaction(async (tx) => {
      const to = await transactionNow(tx);
      const from = new Date(to.getTime() - days * DAY_MS);
      const createdAt = { gte: from, lte: to };
      const byCategory = await tx.supportTicket.groupBy({
        by: ['category'],
        where: { createdAt },
        _count: { _all: true },
      });
      const byArticle = await tx.supportTicket.groupBy({
        by: ['sourceFaqArticleId'],
        where: { createdAt, sourceFaqArticleId: { not: null } },
        _count: { _all: true },
      });
      const counts = new Map(byArticle.map((row) => [row.sourceFaqArticleId, row._count._all]));
      const articles = await tx.supportFaqArticle.findMany({
        where: { id: { in: [...counts.keys()].filter((id) => id !== null) } },
        select: { id: true, category: true, question: true, published: true },
      });
      return {
        days,
        from: from.toISOString(),
        to: to.toISOString(),
        categories: supportTicketCategorySchema.options.map((category) => ({
          category,
          ticketCount: byCategory.find((row) => row.category === category)?._count._all ?? 0,
        })),
        faqArticles: articles
          .map(({ id, ...article }) => ({
            articleId: id,
            ...article,
            ticketCount: counts.get(id) ?? 0,
          }))
          .sort((a, b) => b.ticketCount - a.ticketCount || (a.articleId < b.articleId ? -1 : 1)),
      };
    });
  }

  private replaceContent(
    session: AdminRequestSession,
    articleId: string,
    input: BackofficeFaqArticleUpdateRequest,
    requestId: string,
    published: boolean,
  ): Promise<BackofficeFaqArticleDetailResponse> {
    const { category, question, answer, placements, expectedUpdatedAt } = input;
    return this.change(
      {
        session,
        requestId,
        articleId,
        expectedUpdatedAt,
        action: published ? 'FAQ_PUBLISHED_UPDATE' : 'FAQ_DRAFT_UPDATE',
        published,
      },
      { category, question, answer },
      async (tx) => {
        await tx.supportFaqPlacement.deleteMany({
          where: { articleId, surface: { notIn: placements.map(({ surface }) => surface) } },
        });
        for (const { surface, sortOrder } of placements) {
          await tx.supportFaqPlacement.upsert({
            where: { articleId_surface: { articleId, surface } },
            create: { articleId, surface, sortOrder },
            update: { sortOrder },
          });
        }
      },
    );
  }

  /** The conditional update locks the article row first, so the placements of two writes never mix. */
  private async change(
    change: FaqChange,
    data: Partial<Pick<FaqDetailRow, 'category' | 'question' | 'answer' | 'published'>>,
    then: (tx: BackofficeTransaction) => Promise<void> = async () => {},
  ): Promise<BackofficeFaqArticleDetailResponse> {
    const { articleId, published } = change;
    const row = await this.prisma.$transaction(async (tx) => {
      const now = await transactionNow(tx);
      const read = await findArticle(tx, articleId);
      if (
        read.published !== published ||
        read.updatedAt.getTime() !== Date.parse(change.expectedUpdatedAt)
      ) {
        throw changedSince();
      }
      const changed = await tx.supportFaqArticle.updateMany({
        where: { id: articleId, published, updatedAt: read.updatedAt },
        data: { ...data, updatedAt: nextUpdatedAt(read.updatedAt, now) },
      });
      if (changed.count !== 1) throw changedSince();
      await then(tx);
      const next = await findArticle(tx, articleId);
      await this.record(tx, change, next);
      return next;
    });
    return serializeFaqDetail(row);
  }

  /** Facts of the article only: never its question or answer (operator-access.md OA-R7). */
  private async record(
    tx: BackofficeTransaction,
    change: Pick<FaqChange, 'session' | 'requestId' | 'action'>,
    article: FaqDetailRow,
  ): Promise<void> {
    await this.audit.record(tx, {
      ...adminActor({ ...change.session, requestId: change.requestId }),
      action: change.action,
      targetType: 'SUPPORT_FAQ_ARTICLE',
      targetId: article.id,
      result: 'SUCCEEDED',
      metadata: {
        category: article.category,
        published: article.published,
        // Where members meet it: the order on each surface, or none.
        supportCenterOrder: orderOn(article, 'SUPPORT_CENTER'),
        landingOrder: orderOn(article, 'LANDING'),
      },
    });
  }
}

/** Later than the time the operator read, also when the clock has not moved on: that time is the article's version. */
export function nextUpdatedAt(read: Date, now: Date): Date {
  return new Date(Math.max(now.getTime(), read.getTime() + 1));
}

const orderOn = ({ placements }: FaqDetailRow, surface: SupportFaqSurface): number | null =>
  placements.find((placement) => placement.surface === surface)?.sortOrder ?? null;

async function findArticle(
  client: Pick<BackofficeTransaction, 'supportFaqArticle'>,
  articleId: string,
): Promise<FaqDetailRow> {
  const row = await client.supportFaqArticle.findUnique({
    where: { id: articleId },
    select: FAQ_DETAIL_SELECT,
  });
  if (!row) throw new BackofficeApiError('not_found');
  return row;
}

const changedSince = () =>
  new BackofficeApiError(
    'conflict',
    'the article was saved since or its state does not allow this change',
  );
