import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import type { Prisma } from '@repo/database/client';
import type { AdminAuditWriter } from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { addMs, DAY_MS, MINUTE_MS, type Clock } from '#platform/time/clock.js';
import { errorName } from '#platform/observability/error-name.js';
import type { RetainedDataAccess } from './retained-data-access.js';
import { accessLogRows, vaultTargetsOf, type AccessLogRequest } from './retention-access-log.js';
import { DISCLOSURE_KIND, DISCLOSURE_WINDOW_MS } from './retention-request-records.js';

export const DISCLOSURE_RECORDS_INTERVAL_MS = 10 * MINUTE_MS;
export const DISCLOSURE_RECORDS_FIRST_RUN_DELAY_MS = MINUTE_MS;

/** How far back a run looks. Older gaps are not filled, and a purged audit row is not written again (OA-R7). */
const LOOK_BACK_MS = 30 * DAY_MS;
/** An opening ends within seconds; one without any result after this long was cut off. */
const INTERRUPTED_AFTER_MS = 10 * MINUTE_MS;
/** One transaction writes this many rows at most, so an opening never waits long for the single connection. */
const TARGETS_PER_TRANSACTION = 100;
const AUDIT_ROWS_PER_READ = 100;
const DENIAL_TRANSACTION = { maxWait: 2_000, timeout: 5_000 } as const;

const DENIAL_SELECT = {
  id: true,
  approvalRequest: {
    select: {
      id: true,
      retentionTargetType: true,
      retentionTargetIds: true,
      retentionAccessReason: true,
    },
  },
} satisfies Prisma.AdminAuditEventSelect;

/** The audit rows of a disclosure request that ended without data: each has a DENIED access log row per target. */
const DENIAL_AUDIT_ROWS = {
  approvalRequest: { is: { kind: DISCLOSURE_KIND } },
  OR: [
    { action: 'RETENTION_DISCLOSE', result: { in: ['DENIED', 'FAILED'] } },
    { action: { in: ['RETENTION_REQUEST_REJECT', 'RETENTION_REQUEST_CANCEL'] } },
  ],
} satisfies Prisma.AdminAuditEventWhereInput;

type SystemCause = 'request_expired' | 'approval_expired' | 'interrupted';

/**
 * Pairs every refusal and failure of a disclosure request with its DENIED rows in `RetentionAccessLog` (OA-R11). The two
 * tables belong to different database accounts, so no transaction covers both: the request path writes the audit row,
 * tries the pair once, and the timer fills what that try missed. The timer also records what no request reports, an
 * expired request, an approval nobody used and an opening that was cut off.
 */
export class DisclosureDenials {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly retained: RetainedDataAccess | null,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
    private readonly clock: Clock,
  ) {}

  /** Tries the DENIED rows of an audit row once. It never fails: the timer fills what is missing. */
  async pair(auditEventId: string): Promise<void> {
    if (!this.retained) {
      return;
    }
    try {
      const row = await this.prisma.adminAuditEvent.findUnique({
        where: { id: auditEventId },
        select: DENIAL_SELECT,
      });
      if (row) {
        await this.writeMissing(this.retained, row);
      }
    } catch (error) {
      this.failed('backoffice_disclosure_denial_deferred', error);
    }
  }

  /** Closes pending disclosure requests past their seven days, all of them or the one named. */
  async closeExpired(approvalRequestId?: string): Promise<void> {
    const now = this.clock.now();
    const expired = {
      kind: DISCLOSURE_KIND,
      status: 'PENDING',
      expiresAt: { lte: now },
    } as const;
    const requests = await this.prisma.adminApprovalRequest.findMany({
      where: { ...expired, ...(approvalRequestId ? { id: approvalRequestId } : {}) },
      select: { id: true },
    });
    for (const { id } of requests) {
      const auditEventId = await this.prisma.$transaction(async (tx) => {
        const closed = await tx.adminApprovalRequest.updateMany({
          where: { ...expired, id },
          data: { status: 'EXPIRED', closedAt: now },
        });
        return closed.count === 1 ? this.recordSystem(tx, id, 'request_expired') : null;
      });
      if (auditEventId) {
        await this.pair(auditEventId);
      }
    }
  }

  async collectOnce(): Promise<void> {
    if (!this.retained) {
      return;
    }
    try {
      const now = await this.prisma.databaseNow();
      await this.closeExpired();
      await this.recordUnusedApprovals();
      await this.recordInterrupted(this.retained, now);
      this.metrics.disclosureRecordsChecked(await this.fillMissing(this.retained, now), now);
    } catch (error) {
      this.failed('backoffice_disclosure_records_failed', error);
      throw error;
    }
  }

  /** An approval nobody used within its 24 hours, once per request; an opening tried too late already wrote its row. */
  private async recordUnusedApprovals(): Promise<void> {
    const now = this.clock.now();
    const unused = {
      kind: DISCLOSURE_KIND,
      status: 'APPROVED',
      consumedAt: null,
      closedAt: {
        lte: addMs(now, -DISCLOSURE_WINDOW_MS),
        gt: addMs(now, -DISCLOSURE_WINDOW_MS - LOOK_BACK_MS),
      },
      auditEvents: {
        none: {
          action: 'RETENTION_DISCLOSE',
          metadata: { path: ['cause'], equals: 'approval_expired' },
        },
      },
    } satisfies Prisma.AdminApprovalRequestWhereInput;
    await this.recordOnce(unused, 'approval_expired');
  }

  /**
   * An opening whose approval was used but that left neither a result nor a failure row: the process stopped between the
   * two. Refused later tries (`already_opened`) say nothing about it.
   */
  private async recordInterrupted(retained: RetainedDataAccess, now: Date): Promise<void> {
    const unfinished = {
      kind: DISCLOSURE_KIND,
      consumedAt: { lte: addMs(now, -INTERRUPTED_AFTER_MS), gt: addMs(now, -LOOK_BACK_MS) },
      auditEvents: { none: { action: 'RETENTION_DISCLOSE', result: 'FAILED' } },
    } satisfies Prisma.AdminApprovalRequestWhereInput;
    const openings = await this.prisma.adminAuditEvent.findMany({
      where: {
        action: 'RETENTION_DISCLOSE',
        result: 'SUCCEEDED',
        approvalRequest: { is: unfinished },
      },
      select: { id: true, approvalRequestId: true },
    });
    const logged = await this.loggedTargets(
      retained,
      openings.map((opening) => ({ id: opening.id, requestId: opening.approvalRequestId })),
    );
    const requestIds = openings
      .filter((opening) => !logged.has(opening.id))
      .flatMap((opening) => (opening.approvalRequestId ? [opening.approvalRequestId] : []));
    if (requestIds.length > 0) {
      await this.recordOnce({ ...unfinished, id: { in: requestIds } }, 'interrupted');
    }
  }

  /** Writes the system row of each matching request; the condition is read again in the writing transaction. */
  private async recordOnce(
    where: Prisma.AdminApprovalRequestWhereInput,
    cause: SystemCause,
  ): Promise<void> {
    const requests = await this.prisma.adminApprovalRequest.findMany({
      where,
      select: { id: true },
    });
    for (const { id } of requests) {
      const auditEventId = await this.prisma.serializable(async (tx) => {
        const still = await tx.adminApprovalRequest.count({ where: { AND: [where, { id }] } });
        return still === 1 ? this.recordSystem(tx, id, cause) : null;
      });
      if (auditEventId) {
        await this.pair(auditEventId);
      }
    }
  }

  private recordSystem(
    tx: BackofficeTransaction,
    approvalRequestId: string,
    cause: SystemCause,
  ): Promise<string> {
    return this.audit.record(tx, {
      actorType: 'SYSTEM',
      action: 'RETENTION_DISCLOSE',
      targetType: 'ADMIN_APPROVAL_REQUEST',
      targetId: approvalRequestId,
      approvalRequestId,
      result: cause === 'interrupted' ? 'FAILED' : 'DENIED',
      metadata: { cause },
    });
  }

  /** Fills the DENIED rows of the look-back window and returns how many targets still have none. */
  private async fillMissing(retained: RetainedDataAccess, now: Date): Promise<number> {
    let missing = 0;
    let after = '';
    for (;;) {
      const rows = await this.prisma.adminAuditEvent.findMany({
        where: {
          AND: [
            DENIAL_AUDIT_ROWS,
            { occurredAt: { gt: addMs(now, -LOOK_BACK_MS) }, id: { gt: after } },
          ],
        },
        orderBy: { id: 'asc' },
        take: AUDIT_ROWS_PER_READ,
        select: DENIAL_SELECT,
      });
      const logged = await this.loggedTargets(
        retained,
        rows.map((row) => ({ id: row.id, requestId: row.approvalRequest?.id ?? null })),
      );
      for (const row of rows) {
        const targets = row.approvalRequest?.retentionTargetIds.length ?? 0;
        const open = targets - (logged.get(row.id) ?? 0);
        if (open > 0) {
          try {
            await this.writeMissing(retained, row);
          } catch (error) {
            this.failed('backoffice_disclosure_denial_deferred', error);
            missing += open;
          }
        }
      }
      const last = rows.at(-1);
      if (!last || rows.length < AUDIT_ROWS_PER_READ) {
        return missing;
      }
      after = last.id;
    }
  }

  /** How many access log rows name each audit row. */
  private async loggedTargets(
    retained: RetainedDataAccess,
    rows: readonly { readonly id: string; readonly requestId: string | null }[],
  ): Promise<ReadonlyMap<string, number>> {
    if (rows.length === 0) {
      return new Map();
    }
    const counts = await retained.prisma.retentionAccessLog.groupBy({
      by: ['adminAuditEventId'],
      where: {
        adminApprovalRequestId: { in: rows.flatMap((row) => row.requestId ?? []) },
        adminAuditEventId: { in: rows.map((row) => row.id) },
      },
      _count: { _all: true },
    });
    return new Map(counts.map((row) => [row.adminAuditEventId ?? '', row._count._all]));
  }

  /**
   * Inserts the DENIED rows an audit row has no pair for. The lock is per audit row, so the request path and the timer,
   * or two instances during a rollout, never write the same target twice.
   */
  private async writeMissing(
    retained: RetainedDataAccess,
    row: Prisma.AdminAuditEventGetPayload<{ select: typeof DENIAL_SELECT }>,
  ): Promise<void> {
    const request = accessLogRequest(row.approvalRequest);
    if (!request) {
      return;
    }
    for (let written = TARGETS_PER_TRANSACTION; written === TARGETS_PER_TRANSACTION;) {
      written = await retained.prisma.$transaction(async (tx) => {
        await tx.$queryRawTyped(acquireTransactionAdvisoryLock('retention_access_log', row.id));
        const logged = await tx.retentionAccessLog.findMany({
          where: { adminApprovalRequestId: request.id, adminAuditEventId: row.id },
          select: { retainedIdentityId: true, retainedVaultObjectId: true },
        });
        const have = new Set(
          logged.map((entry) => entry.retainedIdentityId ?? entry.retainedVaultObjectId),
        );
        const targetIds = request.targetIds
          .filter((id) => !have.has(id))
          .slice(0, TARGETS_PER_TRANSACTION);
        if (targetIds.length > 0) {
          await tx.retentionAccessLog.createMany({
            data: accessLogRows({
              request,
              auditEventId: row.id,
              targets: targetIds.map((id) => ({ id, result: 'DENIED' })),
              vaultTargets: await vaultTargetsOf(tx, request.targetType, targetIds),
              now: await transactionNow(tx),
            }),
          });
        }
        return targetIds.length;
      }, DENIAL_TRANSACTION);
    }
  }

  // The driver message can carry connection details, so only the error type is logged.
  private failed(event: string, error: unknown): void {
    this.logger.event('error', event, {
      error: errorName(error),
    });
  }
}

function accessLogRequest(
  request: Prisma.AdminAuditEventGetPayload<{ select: typeof DENIAL_SELECT }>['approvalRequest'],
): AccessLogRequest | null {
  if (!request?.retentionTargetType || !request.retentionAccessReason) {
    return null;
  }
  return {
    id: request.id,
    targetType: request.retentionTargetType,
    targetIds: request.retentionTargetIds,
    reason: request.retentionAccessReason,
  };
}
