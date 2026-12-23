import { readMemberNicknames } from '@repo/account-data-access';
import {
  countOpenNicknameReviews,
  dismissNicknameReview,
  findNicknameReview,
  listNicknameReviews,
  type NicknameReviewRow,
} from '@repo/moderation-data-access';
import type {
  NicknameRecheckResponse,
  NicknameReviewDismissRequest,
  NicknameReviewDismissResponse,
  NicknameReviewItem,
  NicknameReviewListQuery,
  NicknameReviewListResponse,
} from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '../audit/admin-audit-writer.js';
import type { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import { nextPageAfter, pageCursor } from '../platform/http/keyset-page.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import type { NicknameRecheckRunner } from './nickname-recheck.js';

/**
 * Members whose nickname the word list finds (README §14). The list names members by id only; the operator opens one for
 * the purpose `NICKNAME_REVIEW` to see the nickname (operator-access.md OA-R12).
 */
export class NicknameReviewsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly recheckRunner: NicknameRecheckRunner,
  ) {}

  async list(query: NicknameReviewListQuery): Promise<NicknameReviewListResponse> {
    const [rows, openCount, lastRecheck] = await Promise.all([
      listNicknameReviews(this.prisma, query.status, {
        after: pageCursor(query),
        limit: query.limit,
      }),
      countOpenNicknameReviews(this.prisma),
      this.recheckRunner.last(),
    ]);
    return {
      items: rows.map(serializeItem),
      nextPage: nextPageAfter(rows, query.limit, (row) => row.detectedAt),
      openCount,
      lastRecheck,
    };
  }

  async recheck(session: AdminRequestSession, requestId: string): Promise<NicknameRecheckResponse> {
    return { recheck: await this.recheckRunner.run({ ...session, requestId }) };
  }

  /** Closes an open item as nothing wrong, for the nickname the operator read and no other. */
  async dismiss(
    session: AdminRequestSession,
    itemId: string,
    { expectedNickname }: NicknameReviewDismissRequest,
    requestId: string,
  ): Promise<NicknameReviewDismissResponse> {
    const item = await this.prisma.serializable(async (tx) => {
      const read = await findNicknameReview(tx, itemId);
      if (read === null) throw new BackofficeApiError('not_found');
      const [member] = await readMemberNicknames(tx, [read.userId]);
      if (read.status !== 'OPEN' || member?.nickname !== expectedNickname) throw changedSince();
      const operatorAuditEventId = await this.audit.record(tx, {
        ...adminActor({ ...session, requestId }),
        action: 'NICKNAME_REVIEW_DISMISS',
        targetType: 'USER_ACCOUNT',
        targetId: read.userId,
        result: 'SUCCEEDED',
        metadata: { reviewItemId: read.id },
      });
      const closed = await dismissNicknameReview(tx, {
        id: read.id,
        member,
        operatorAuditEventId,
        now: await transactionNow(tx),
      });
      if (closed === null) throw changedSince();
      return closed;
    });
    return { item: serializeItem(item) };
  }
}

function serializeItem(row: NicknameReviewRow): NicknameReviewItem {
  return {
    id: row.id,
    userId: row.userId,
    status: row.status,
    detectedAt: row.detectedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
  };
}

const changedSince = () =>
  new BackofficeApiError('conflict', 'the item is closed or the nickname changed since');
