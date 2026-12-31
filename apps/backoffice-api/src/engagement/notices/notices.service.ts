import { randomUUID } from 'node:crypto';
import type { Prisma } from '@repo/database/client';
import type { AdminAuditAction } from '@repo/database/enums';
import {
  newEndProblem,
  noticeStage,
  publicationTimesProblem,
  type BackofficeNoticeDetailResponse,
  type BackofficeNoticeDraftCreateRequest,
  type BackofficeNoticeDraftUpdateRequest,
  type BackofficeNoticeListQuery,
  type BackofficeNoticeListResponse,
  type BackofficeNoticePublishedUpdateRequest,
  type BackofficeNoticePublishRequest,
  type BackofficeNoticeRevisionRequest,
  type NoticeStage,
} from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { decodeNoticeCursor, encodeNoticeCursor } from './notice-cursor.js';
import {
  NOTICE_DETAIL_SELECT,
  NOTICE_SELECT,
  noticeContentColumns,
  serializeNotice,
  serializeNoticeDetail,
  toDate,
  type NoticeDetailRow,
} from './notice-records.js';

/** One write to a notice: who asks, which notice, at which revision, and the stages it is allowed in. */
interface NoticeChange {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly noticeId: string;
  readonly revision: number;
  readonly action: AdminAuditAction;
  readonly stages: readonly NoticeStage[];
}

/**
 * Notices: drafts, publication and withdrawal (README §9). Each write reads the notice and the database clock in one
 * transaction, checks the stage it is allowed in, changes the row only at the state and revision it read, and appends
 * its audit row there; the loser of two concurrent writes gets `conflict` and leaves no audit row.
 */
export class NoticesService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
  ) {}

  /** Newest created first: the creation time does not move when a notice is saved between pages. */
  async list(query: BackofficeNoticeListQuery): Promise<BackofficeNoticeListResponse> {
    const cursor = query.cursor === undefined ? null : decodeNoticeCursor(query.cursor);
    const rows = await this.prisma.globalNotice.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.severity ? { severity: query.severity } : {}),
        ...(cursor
          ? {
              createdAt: { lte: cursor.createdAt },
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: query.limit + 1,
      select: NOTICE_SELECT,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasNextPage = rows.length > query.limit;
    return {
      items: page.map(serializeNotice),
      pageInfo: { hasNextPage, nextCursor: hasNextPage && last ? encodeNoticeCursor(last) : null },
    };
  }

  async detail(noticeId: string): Promise<BackofficeNoticeDetailResponse> {
    return serializeNoticeDetail(await findNotice(this.prisma, noticeId));
  }

  async createDraft(
    session: AdminRequestSession,
    input: BackofficeNoticeDraftCreateRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.globalNotice.create({
        data: {
          id: randomUUID(),
          ...noticeContentColumns(input),
          publishedAt: toDate(input.publishedAt),
          createdByAdminId: session.accountId,
          updatedByAdminId: session.accountId,
        },
        select: NOTICE_DETAIL_SELECT,
      });
      await this.record(tx, { session, requestId, action: 'NOTICE_DRAFT_CREATE' }, created);
      return created;
    });
    return serializeNoticeDetail(row);
  }

  /** A draft keeps times that already passed; only a publish request refuses them. */
  updateDraft(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticeDraftUpdateRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        noticeId,
        revision: input.revision,
        action: 'NOTICE_DRAFT_UPDATE',
        stages: ['draft'],
      },
      () => ({ ...noticeContentColumns(input), publishedAt: toDate(input.publishedAt) }),
    );
  }

  /** The draft row goes; the audit row keeps that it was there. */
  async discardDraft(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticeRevisionRequest,
    requestId: string,
  ): Promise<void> {
    const change: NoticeChange = {
      session,
      requestId,
      noticeId,
      revision: input.revision,
      action: 'NOTICE_DRAFT_DISCARD',
      stages: ['draft'],
    };
    await this.prisma.$transaction(async (tx) => {
      const { row } = await readForChange(tx, change);
      const discarded = await tx.globalNotice.deleteMany({
        where: { id: noticeId, status: row.status, revision: input.revision },
      });
      if (discarded.count !== 1) throw changedSince();
      await this.record(tx, change, row);
    });
  }

  publish(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticePublishRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        noticeId,
        revision: input.revision,
        action: 'NOTICE_PUBLISH',
        stages: ['draft'],
      },
      (row, now) => {
        const planned = toDate(input.publishedAt);
        if (publicationTimesProblem(planned, row.expiresAt, now) !== null) {
          throw new BackofficeApiError(
            'invalid_request',
            'a planned start is ahead of now and the end is after the start',
          );
        }
        return { status: 'PUBLISHED', publishedAt: planned ?? now };
      },
    );
  }

  /** Back to a draft; the start stays as its planned start. */
  cancelSchedule(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticeRevisionRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        noticeId,
        revision: input.revision,
        action: 'NOTICE_SCHEDULE_CANCEL',
        stages: ['scheduled'],
      },
      () => ({ status: 'DRAFT' }),
    );
  }

  /** Members read the change in the same row; the start does not move. */
  updatePublished(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticePublishedUpdateRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        noticeId,
        revision: input.revision,
        action: 'NOTICE_PUBLISHED_UPDATE',
        stages: ['scheduled', 'live'],
      },
      (row, now) => {
        const columns = noticeContentColumns(input);
        if (newEndProblem(row.publishedAt, columns.expiresAt, now) !== null) {
          throw new BackofficeApiError(
            'invalid_request',
            'the end is ahead of now and after the start',
          );
        }
        return columns;
      },
    );
  }

  withdraw(
    session: AdminRequestSession,
    noticeId: string,
    input: BackofficeNoticeRevisionRequest,
    requestId: string,
  ): Promise<BackofficeNoticeDetailResponse> {
    return this.change(
      {
        session,
        requestId,
        noticeId,
        revision: input.revision,
        action: 'NOTICE_WITHDRAW',
        stages: ['live'],
      },
      (_row, now) => ({ status: 'WITHDRAWN', withdrawnAt: now }),
    );
  }

  private async change(
    change: NoticeChange,
    columns: (row: NoticeDetailRow, now: Date) => Prisma.GlobalNoticeUncheckedUpdateManyInput,
  ): Promise<BackofficeNoticeDetailResponse> {
    const row = await this.prisma.$transaction(async (tx) => {
      const current = await readForChange(tx, change);
      const saved = await tx.globalNotice.updateMany({
        where: { id: change.noticeId, status: current.row.status, revision: change.revision },
        data: {
          ...columns(current.row, current.now),
          updatedByAdminId: change.session.accountId,
          revision: { increment: 1 },
        },
      });
      if (saved.count !== 1) throw changedSince();
      const next = await findNotice(tx, change.noticeId);
      await this.record(tx, change, next);
      return next;
    });
    return serializeNoticeDetail(row);
  }

  /** Facts of the notice only: never its title, summary or body (operator-access.md OA-R7). */
  private async record(
    tx: BackofficeTransaction,
    change: Pick<NoticeChange, 'session' | 'requestId' | 'action'>,
    notice: NoticeDetailRow,
  ): Promise<void> {
    await this.audit.record(tx, {
      ...adminActor({ ...change.session, requestId: change.requestId }),
      action: change.action,
      targetType: 'GLOBAL_NOTICE',
      targetId: notice.id,
      result: 'SUCCEEDED',
      metadata: {
        severity: notice.severity,
        revision: notice.revision,
        publishedAt: notice.publishedAt?.toISOString() ?? null,
        expiresAt: notice.expiresAt?.toISOString() ?? null,
      },
    });
  }
}

async function findNotice(
  client: Pick<BackofficeTransaction, 'globalNotice'>,
  noticeId: string,
): Promise<NoticeDetailRow> {
  const row = await client.globalNotice.findUnique({
    where: { id: noticeId },
    select: NOTICE_DETAIL_SELECT,
  });
  if (!row) throw new BackofficeApiError('not_found');
  return row;
}

/** The notice as the operator read it, in a stage the change is allowed in; a change since then is `conflict`. */
async function readForChange(
  tx: BackofficeTransaction,
  change: Pick<NoticeChange, 'noticeId' | 'revision' | 'stages'>,
): Promise<{ row: NoticeDetailRow; now: Date }> {
  const now = await transactionNow(tx);
  const row = await findNotice(tx, change.noticeId);
  if (row.revision !== change.revision || !change.stages.includes(noticeStage(row, now))) {
    throw changedSince();
  }
  return { row, now };
}

const changedSince = () =>
  new BackofficeApiError(
    'conflict',
    'the notice was saved since or its stage does not allow this change',
  );
