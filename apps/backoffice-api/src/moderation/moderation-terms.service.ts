import {
  createOperationsTerm,
  listModerationTerms,
  updateOperationsTerm,
  type ModerationTermRow,
} from '@repo/moderation-data-access';
import type {
  ModerationTerm,
  ModerationTermCreateRequest,
  ModerationTermListQuery,
  ModerationTermListResponse,
  ModerationTermUpdateRequest,
  ModerationTermWriteReason,
  ModerationTermWriteResponse,
  NicknameRecheck,
} from '@repo/shared/backoffice';
import { adminActor, type AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import { BackofficeApiError } from '#platform/http/api-error.js';
import { nextPageAfter, pageCursor } from '#platform/http/keyset-page.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import { isUniqueConstraintError } from '#platform/database/prisma-error.js';
import { errorName } from '#platform/observability/error-name.js';
import type { NicknameRecheckRunner } from './nickname-recheck.js';

/** One write to the word list: who asks and why. */
interface TermWrite {
  readonly session: AdminRequestSession;
  readonly requestId: string;
  readonly action: 'MODERATION_TERM_CREATE' | 'MODERATION_TERM_UPDATE';
  readonly reason: ModerationTermWriteReason;
}

/**
 * The word list (README §14). An operator adds and changes `OPERATIONS` terms; the reference seed owns the others. Each
 * write appends its audit row in the same transaction, and every nickname is checked after the commit. The transaction is
 * serializable because the check is: a check that still ran with the list before this write cannot commit after the one
 * this write starts.
 */
export class ModerationTermsService {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly recheckRunner: NicknameRecheckRunner,
    private readonly logger: BackofficeLogger,
  ) {}

  async list(query: ModerationTermListQuery): Promise<ModerationTermListResponse> {
    const { text, category, surface, source, active, limit } = query;
    const rows = await listModerationTerms(
      this.prisma,
      { text, category, surface, source, active },
      { after: pageCursor(query), limit },
    );
    return {
      terms: rows.map(serializeTerm),
      nextPage: nextPageAfter(rows, limit, (row) => row.createdAt),
    };
  }

  create(
    session: AdminRequestSession,
    { reason, ...term }: ModerationTermCreateRequest,
    requestId: string,
  ): Promise<ModerationTermWriteResponse> {
    return this.write({ session, requestId, action: 'MODERATION_TERM_CREATE', reason }, (tx, now) =>
      createOperationsTerm(tx, term, now),
    );
  }

  update(
    session: AdminRequestSession,
    termId: string,
    { reason, expectedUpdatedAt, ...term }: ModerationTermUpdateRequest,
    requestId: string,
  ): Promise<ModerationTermWriteResponse> {
    return this.write(
      { session, requestId, action: 'MODERATION_TERM_UPDATE', reason },
      async (tx, now) => {
        const update = await updateOperationsTerm(
          tx,
          { id: termId, expectedUpdatedAt: new Date(expectedUpdatedAt), ...term },
          now,
        );
        if (update.outcome === 'not_found') throw new BackofficeApiError('not_found');
        if (update.outcome === 'conflict') {
          throw new BackofficeApiError(
            'conflict',
            'the term is a reference term or was saved since it was read',
          );
        }
        return update.term;
      },
    );
  }

  private async write(
    write: TermWrite,
    change: (tx: BackofficeTransaction, now: Date) => Promise<ModerationTermRow>,
  ): Promise<ModerationTermWriteResponse> {
    const term = await this.save(write, change);
    return { term: serializeTerm(term), recheck: await this.recheck(write) };
  }

  private async save(
    { session, requestId, action, reason }: TermWrite,
    change: (tx: BackofficeTransaction, now: Date) => Promise<ModerationTermRow>,
  ): Promise<ModerationTermRow> {
    try {
      return await this.prisma.serializable(async (tx) => {
        const term = await change(tx, await transactionNow(tx));
        await this.audit.record(tx, {
          ...adminActor({ ...session, requestId }),
          action,
          targetType: 'MODERATION_TERM',
          targetId: term.id,
          result: 'SUCCEEDED',
          reason,
          // How the term applies, never the word: it may be a member's nickname (OA-R7).
          metadata: {
            category: term.category,
            matchMode: term.matchMode,
            surface: term.surface,
            isActive: term.isActive,
          },
        });
        return term;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new BackofficeApiError('conflict', 'the same term is already in the list');
      }
      throw error;
    }
  }

  /** The term is saved already, so a failed check is told to the operator instead of failing the write. */
  private async recheck({ session, requestId }: TermWrite): Promise<NicknameRecheck | null> {
    try {
      return await this.recheckRunner.run({ ...session, requestId });
    } catch (error) {
      this.logger.event('error', 'backoffice_nickname_recheck_failed', {
        requestId,
        errorName: errorName(error),
      });
      return null;
    }
  }
}

function serializeTerm(row: ModerationTermRow): ModerationTerm {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
