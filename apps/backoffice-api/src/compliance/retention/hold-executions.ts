import type { Prisma } from '@repo/database/client';
import { setTransactionStatementTimeout } from '@repo/database/sql';
import {
  placeRetentionHoldTx,
  releaseRetentionHoldTx,
  RETENTION_POLICY_VERSION,
  type RetentionHoldSubject,
} from '@repo/retention-data-access';
import {
  RETENTION_HOLD_OVERDUE_MINUTES,
  RETENTION_HOLD_RETRY_MINUTES,
  RETENTION_HOLD_REVIEW_YEARS,
} from '@repo/shared/backoffice';
import {
  adminActor,
  type AdminAuditWriter,
  type AuditActor,
} from '#operator/audit/admin-audit-writer.js';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '#platform/database/backoffice-prisma.js';
import { transactionNow } from '#platform/database/transaction-now.js';
import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type { BackofficeMetrics } from '#platform/observability/backoffice-metrics.js';
import { addMs, MINUTE_MS, type Clock } from '#platform/time/clock.js';
import { errorName } from '#platform/observability/error-name.js';
import type { RetainedDataAccess } from './retained-data-access.js';
import {
  HOLD_KINDS,
  holdContent,
  isHoldKind,
  RETENTION_REQUEST_SELECT,
  WAITING_HOLD_REQUEST,
  type HoldReleaseCreate,
  type HoldRequestCreate,
  type RetentionRequestRow,
} from './retention-request-records.js';

export const HOLD_EXECUTIONS_INTERVAL_MS = RETENTION_HOLD_RETRY_MINUTES * MINUTE_MS;
export const HOLD_EXECUTIONS_FIRST_RUN_DELAY_MS = 2 * MINUTE_MS;

/** An approved request that still waits after this long raises the alert. */
const OVERDUE_AFTER_MS = RETENTION_HOLD_OVERDUE_MINUTES * MINUTE_MS;
/** One transaction changes this many holds at most, so an opening never waits long for the single connection. */
const HOLDS_PER_TRANSACTION = 50;

/** How a run shares the one disclosure connection. */
interface Pace {
  readonly attempts: number;
  readonly limits: { readonly maxWait: number; readonly timeout: number };
  /** No new transaction starts after this many milliseconds; the timer takes the rest. */
  readonly startWithinMs: number;
}

/**
 * Inside the approval request, which the BFF gives ten seconds: the last transaction starts within three and takes three
 * at most.
 */
const AFTER_APPROVAL: Pace = {
  attempts: 1,
  limits: { maxWait: 1_000, timeout: 2_000 },
  startWithinMs: 3_000,
};
const TIMER: Pace = {
  attempts: 3,
  limits: { maxWait: 5_000, timeout: 5_000 },
  startWithinMs: Number.POSITIVE_INFINITY,
};

/** How many retained identities and vault objects the hold or its release reached. */
interface Reached {
  readonly identities: number;
  readonly vaultObjects: number;
}

/**
 * Carries out approved hold requests (OA-R11). The approval and the holds belong to different database accounts, so no
 * transaction covers both: the approval commits first, the holds follow in small transactions that can run again without
 * doing anything twice, and one conditional UPDATE marks the request as carried out. The request path tries it at once
 * and the timer takes what that left. No log line or gauge names a target, a case or a request.
 */
export class HoldExecutions {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly audit: AdminAuditWriter,
    private readonly retained: RetainedDataAccess | null,
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
    private readonly clock: Clock,
  ) {}

  /** Tries a request right after its approval. It never fails: the approval stands and the timer takes the rest. */
  async afterApproval(approvalRequestId: string, actor: AuditActor): Promise<void> {
    if (!this.retained) {
      return;
    }
    try {
      const [request] = await this.waiting(approvalRequestId);
      if (request) {
        await this.carryOut(this.retained, request, AFTER_APPROVAL, actor);
      }
    } catch (error) {
      this.failed('backoffice_retention_hold_execution_failed', error);
    }
  }

  /** One timer run. The overdue count needs the runtime account only, so it is written whatever happens before it. */
  async collectOnce(): Promise<void> {
    if (!this.retained) {
      return;
    }
    try {
      await this.closeExpired();
      for (const request of await this.waiting()) {
        await this.carryOut(this.retained, request, TIMER, null);
      }
    } catch (error) {
      this.failed('backoffice_retention_hold_run_failed', error);
    }
    try {
      const overdue = await this.prisma.adminApprovalRequest.count({
        where: {
          ...WAITING_HOLD_REQUEST,
          closedAt: { lte: addMs(this.clock.now(), -OVERDUE_AFTER_MS) },
        },
      });
      this.metrics.retentionHoldsChecked(overdue, await this.prisma.databaseNow());
    } catch (error) {
      this.failed('backoffice_retention_hold_run_failed', error);
      throw error;
    }
  }

  /** Closes pending hold requests past their seven days, all of them or the one named. */
  async closeExpired(approvalRequestId?: string): Promise<void> {
    const now = this.clock.now();
    const expired = {
      kind: { in: [...HOLD_KINDS] },
      status: 'PENDING',
      expiresAt: { lte: now },
    } satisfies Prisma.AdminApprovalRequestWhereInput;
    const requests = await this.prisma.adminApprovalRequest.findMany({
      where: { ...expired, ...(approvalRequestId ? { id: approvalRequestId } : {}) },
      select: { id: true, kind: true },
    });
    for (const { id, kind } of requests) {
      await this.prisma.$transaction(async (tx) => {
        const closed = await tx.adminApprovalRequest.updateMany({
          where: { ...expired, id },
          data: { status: 'EXPIRED', closedAt: now },
        });
        if (closed.count === 1) {
          await this.audit.record(tx, {
            actorType: 'SYSTEM',
            ...executionEvent({ id, kind }),
            result: 'DENIED',
            metadata: { cause: 'request_expired' },
          });
        }
      });
    }
  }

  private waiting(approvalRequestId?: string): Promise<RetentionRequestRow[]> {
    return this.prisma.adminApprovalRequest.findMany({
      where: { ...WAITING_HOLD_REQUEST, ...(approvalRequestId ? { id: approvalRequestId } : {}) },
      orderBy: [{ closedAt: 'asc' }, { id: 'asc' }],
      select: RETENTION_REQUEST_SELECT,
    });
  }

  private async carryOut(
    retained: RetainedDataAccess,
    request: RetentionRequestRow,
    pace: Pace,
    actor: AuditActor | null,
  ): Promise<void> {
    try {
      const reached = await this.applyHolds(retained, request, pace);
      if (reached) {
        await this.finish(request, reached, actor);
      }
    } catch (error) {
      this.failed('backoffice_retention_hold_execution_failed', error);
      await this.recordFailure(request, errorName(error), actor);
    }
  }

  /** Runs transactions until nothing is left to do, or returns null when the pace ends first. */
  private async applyHolds(
    { prisma }: RetainedDataAccess,
    request: RetentionRequestRow,
    { attempts, limits, startWithinMs }: Pace,
  ): Promise<Reached | null> {
    const content = holdContent(request);
    const decidedAt = request.closedAt;
    if (!decidedAt) {
      throw new Error('an approved request has no decision time');
    }
    const started = performance.now();
    while (performance.now() - started < startWithinMs) {
      const reached = await prisma.serializable(
        async (tx) => {
          // A statement that waits for a row lock would outlive the transaction limit on the only connection.
          await tx.$queryRawTyped(setTransactionStatementTimeout(String(limits.timeout)));
          if (content.kind === 'RETENTION_HOLD_RELEASE') {
            return releaseHolds(tx, content);
          }
          return content.retentionCaseId
            ? continueHolds(tx, content.retentionCaseId, content, decidedAt)
            : placeHolds(tx, request.id, content, decidedAt);
        },
        attempts,
        limits,
      );
      if (reached) {
        return reached;
      }
    }
    return null;
  }

  /** Marks the request as carried out once; only the run that marked it writes the audit row. */
  private async finish(
    request: RetentionRequestRow,
    { identities, vaultObjects }: Reached,
    actor: AuditActor | null,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const finished = await tx.adminApprovalRequest.updateMany({
        where: { ...WAITING_HOLD_REQUEST, id: request.id },
        data: { consumedAt: await transactionNow(tx) },
      });
      if (finished.count === 1) {
        await this.audit.record(tx, {
          ...(actor ? adminActor(actor) : { actorType: 'SYSTEM' as const }),
          ...executionEvent(request),
          result: 'SUCCEEDED',
          metadata: {
            appliedTargetCount: identities + vaultObjects,
            identityCount: identities,
            vaultObjectCount: vaultObjects,
          },
        });
      }
    });
  }

  /** One FAILED row per request, however often it is tried; the gauge says how long it waits. */
  private async recordFailure(
    request: RetentionRequestRow,
    cause: string,
    actor: AuditActor | null,
  ): Promise<void> {
    const event = executionEvent(request);
    try {
      await this.prisma.serializable(async (tx) => {
        const waiting = await tx.adminApprovalRequest.count({
          where: {
            ...WAITING_HOLD_REQUEST,
            id: request.id,
            auditEvents: { none: { action: event.action, result: 'FAILED' } },
          },
        });
        if (waiting === 1) {
          await this.audit.record(tx, {
            ...(actor ? adminActor(actor) : { actorType: 'SYSTEM' as const }),
            ...event,
            result: 'FAILED',
            metadata: { cause },
          });
        }
      });
    } catch (error) {
      this.failed('backoffice_retention_hold_failure_unrecorded', error);
    }
  }

  // The driver message can carry connection details and ids, so only the error type is logged.
  private failed(event: string, error: unknown): void {
    this.logger.event('error', event, { error: errorName(error) });
  }
}

function executionEvent({ id, kind }: Pick<RetentionRequestRow, 'id' | 'kind'>) {
  if (!isHoldKind(kind)) {
    throw new Error('the request is not about a hold');
  }
  return {
    action: kind === 'RETENTION_HOLD' ? 'RETENTION_HOLD_PLACE' : 'RETENTION_HOLD_RELEASE',
    targetType: 'ADMIN_APPROVAL_REQUEST',
    targetId: id,
    approvalRequestId: id,
  } as const;
}

/**
 * When a hold is reviewed again: RETENTION_HOLD_REVIEW_YEARS after its decision, if it has no end or a later one. It follows the decision
 * time, so a run that comes later writes the same.
 */
function reviewDueAt(decidedAt: Date, holdUntil: Date | null): Date | null {
  const due = new Date(decidedAt);
  due.setUTCFullYear(due.getUTCFullYear() + RETENTION_HOLD_REVIEW_YEARS);
  return holdUntil === null || holdUntil > due ? due : null;
}

const identity = (id: string): RetentionHoldSubject => ({ kind: 'retained-identity', id });
const vaultObject = (id: string): RetentionHoldSubject => ({ kind: 'retained-vault-object', id });

/**
 * Holds the next targets that the case of this request does not hold yet, and opens the case with the first ones. A hold
 * on an identity takes that member's vault objects with it; the identity comes first, because an object archived later
 * takes over the holds the identity has then. A released hold counts as held, so nothing comes back after a release.
 */
async function placeHolds(
  tx: BackofficeTransaction,
  approvalRequestId: string,
  { target, reason, legalHoldReason, holdUntil: until }: HoldRequestCreate,
  decidedAt: Date,
): Promise<Reached | null> {
  const holdUntil = until === null ? null : new Date(until);
  const opened = await tx.retentionCase.findFirst({
    where: { adminApprovalRequestId: approvalRequestId },
    select: { id: true },
  });
  const notHeld = opened ? { holds: { none: { retentionCaseId: opened.id } } } : {};
  const ids = { in: [...target.ids] };
  const identities =
    target.type === 'RETAINED_IDENTITY'
      ? await tx.retainedIdentity.findMany({
          where: { id: ids, ...notHeld },
          orderBy: { id: 'asc' },
          take: HOLDS_PER_TRANSACTION,
          select: { id: true },
        })
      : [];
  const vaultObjects = await tx.retainedVaultObject.findMany({
    where: {
      ...(target.type === 'RETAINED_IDENTITY' ? { subjectRetainedIdentityId: ids } : { id: ids }),
      ...notHeld,
    },
    orderBy: { id: 'asc' },
    take: HOLDS_PER_TRANSACTION - identities.length,
    select: { id: true },
  });
  const subjects = [
    ...identities.map(({ id }) => identity(id)),
    ...vaultObjects.map(({ id }) => vaultObject(id)),
  ];
  if (subjects.length === 0) {
    return opened ? countHolds(tx, opened.id, {}) : { identities: 0, vaultObjects: 0 };
  }
  const { id: retentionCaseId } =
    opened ??
    (await tx.retentionCase.create({
      data: {
        reason,
        legalHoldReason: legalHoldReason ?? null,
        retentionHoldUntil: holdUntil,
        adminApprovalRequestId: approvalRequestId,
        reviewDueAt: reviewDueAt(decidedAt, holdUntil),
        policyVersion: RETENTION_POLICY_VERSION,
      },
      select: { id: true },
    }));
  for (const subject of subjects) {
    await placeRetentionHoldTx(tx, { subject, retentionCaseId, holdReason: reason, holdUntil });
  }
  return subjects.length < HOLDS_PER_TRANSACTION ? countHolds(tx, retentionCaseId, {}) : null;
}

/** Gives the holds of the case that are not released the new end, then the case its next review. */
async function continueHolds(
  tx: BackofficeTransaction,
  retentionCaseId: string,
  { reason, holdUntil: until }: HoldRequestCreate,
  decidedAt: Date,
): Promise<Reached | null> {
  const holdUntil = until === null ? null : new Date(until);
  const subjects = await nextSubjects(tx, {
    retentionCaseId,
    releasedAt: null,
    holdUntil: holdUntil === null ? { not: null } : { lt: holdUntil },
  });
  for (const subject of subjects) {
    await placeRetentionHoldTx(tx, { subject, retentionCaseId, holdReason: reason, holdUntil });
  }
  if (subjects.length === HOLDS_PER_TRANSACTION) {
    return null;
  }
  const reached = await countHolds(tx, retentionCaseId, { releasedAt: null });
  if (reached.identities + reached.vaultObjects > 0) {
    await tx.retentionCase.updateMany({
      where: { id: retentionCaseId },
      data: { reviewDueAt: reviewDueAt(decidedAt, holdUntil) },
    });
  }
  return reached;
}

/** Releases the holds of the case; the last transaction takes the case off the yearly review. */
async function releaseHolds(
  tx: BackofficeTransaction,
  { retentionCaseId, releaseReason }: HoldReleaseCreate,
): Promise<Reached | null> {
  const releasedAt = await transactionNow(tx);
  const subjects = await nextSubjects(tx, { retentionCaseId, releasedAt: null });
  for (const subject of subjects) {
    await releaseRetentionHoldTx(tx, { subject, retentionCaseId, releaseReason, releasedAt });
  }
  if (subjects.length === HOLDS_PER_TRANSACTION) {
    return null;
  }
  await tx.retentionCase.updateMany({
    where: { id: retentionCaseId },
    data: { reviewDueAt: null },
  });
  return countHolds(tx, retentionCaseId, { releasedAt: { not: null } });
}

interface HoldFilter {
  readonly retentionCaseId: string;
  readonly releasedAt: null;
  readonly holdUntil?: { readonly not: null } | { readonly lt: Date };
}

/** The next held rows that match, identities first (see {@link placeHolds}). */
async function nextSubjects(
  tx: BackofficeTransaction,
  where: HoldFilter,
): Promise<RetentionHoldSubject[]> {
  const identities = await tx.retainedIdentityHold.findMany({
    where,
    orderBy: { retainedIdentityId: 'asc' },
    take: HOLDS_PER_TRANSACTION,
    select: { retainedIdentityId: true },
  });
  const vaultObjects = await tx.retainedVaultObjectHold.findMany({
    where,
    orderBy: { retainedVaultObjectId: 'asc' },
    take: HOLDS_PER_TRANSACTION - identities.length,
    select: { retainedVaultObjectId: true },
  });
  return [
    ...identities.map((hold) => identity(hold.retainedIdentityId)),
    ...vaultObjects.map((hold) => vaultObject(hold.retainedVaultObjectId)),
  ];
}

async function countHolds(
  tx: BackofficeTransaction,
  retentionCaseId: string,
  filter: { readonly releasedAt?: null | { readonly not: null } },
): Promise<Reached> {
  const where = { retentionCaseId, ...filter };
  return {
    identities: await tx.retainedIdentityHold.count({ where }),
    vaultObjects: await tx.retainedVaultObjectHold.count({ where }),
  };
}
