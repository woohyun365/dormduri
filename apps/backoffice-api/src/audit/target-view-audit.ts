import type { AdminAuditTargetType } from '@repo/database/enums';
import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import type { BackofficeViewPurpose } from '@repo/shared/backoffice';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import type { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import {
  adminActor,
  type AdminAuditRecord,
  type AdminAuditWriter,
  type AuditActor,
} from './admin-audit-writer.js';

/** Targets whose detail holds member personal data. The node that opens another kind adds it here and to the enum. */
export type TargetViewTargetType = Extract<
  AdminAuditTargetType,
  'SUPPORT_TICKET' | 'REPORT_CASE' | 'USER_ACCOUNT'
>;

/** One operator opening more different targets than this within the window raises the bulk view alert (OA-R12). */
export const BULK_TARGET_VIEW_LIMIT = 30;
export const BULK_TARGET_VIEW_WINDOW_MS = 60 * 60 * 1_000;

export interface TargetView {
  readonly actor: AuditActor;
  readonly targetType: TargetViewTargetType;
  readonly targetId: string;
  /** A fixed code of the shared contract, so no free-text reason carries personal data (OA-R12). */
  readonly purpose: BackofficeViewPurpose;
}

/** A member search that found no one. The row holds no target and nothing of the value searched for. */
export interface EmptyMemberLookup {
  readonly actor: AuditActor;
  readonly purpose: BackofficeViewPurpose;
}

/**
 * A search for the code requests of one address, which may belong to no member. The row names no target even when there
 * are requests, only how many were shown.
 */
export interface CodeMailLookupView {
  readonly actor: AuditActor;
  readonly purpose: BackofficeViewPurpose;
  readonly matches: number;
}

/** Records one view in the transaction of the read. */
export type RecordTargetView = (view: TargetView) => Promise<void>;
/** Records one search without a match in the transaction of the read. */
export type RecordEmptyLookup = (lookup: EmptyMemberLookup) => Promise<void>;
/** Records one code mail search in the transaction of the read. */
export type RecordCodeMailLookup = (lookup: CodeMailLookupView) => Promise<void>;

/**
 * Target-view audit for routes whose response holds member personal data (OA-R12). The route reads the target inside
 * `open` and answers only after it returns: a failed audit write rolls the read back and the route answers with an error
 * (OA-R7). Every view past the operator's hourly limit is a security event, raised once the read has committed, so a
 * read that rolled back raises none; the alert carries no account, the audit list names it.
 */
export class TargetViewAudit {
  constructor(
    private readonly audit: AdminAuditWriter,
    private readonly metrics: BackofficeMetrics,
  ) {}

  /** Runs one read in its own transaction. `read` gets the functions that record each target it opens or its search. */
  async open<T>(
    prisma: Pick<BackofficeRuntimePrisma, '$transaction'>,
    read: (
      tx: BackofficeTransaction,
      recordView: RecordTargetView,
      recordEmptyLookup: RecordEmptyLookup,
      recordCodeMailLookup: RecordCodeMailLookup,
    ) => Promise<T>,
  ): Promise<T> {
    let pastLimit = 0;
    const result = await prisma.$transaction((tx) =>
      read(
        tx,
        async (view) => {
          if (await this.record(tx, view)) pastLimit += 1;
        },
        async (lookup) => {
          if (await this.recordLookup(tx, { ...lookup, lookup: 'MEMBER', matches: 0 })) {
            pastLimit += 1;
          }
        },
        async (lookup) => {
          if (await this.recordLookup(tx, { ...lookup, lookup: 'CODE_MAIL' })) pastLimit += 1;
        },
      ),
    );
    for (let event = 0; event < pastLimit; event += 1) {
      this.metrics.securityEvent('bulk_target_view');
    }
    return result;
  }

  /** Writes the audit row and says whether this view is past the limit; `open` raises the event after the commit. */
  record(tx: BackofficeTransaction, view: TargetView): Promise<boolean> {
    return this.write(tx, view.actor, {
      targetType: view.targetType,
      targetId: view.targetId,
      metadata: { purpose: view.purpose },
    });
  }

  /** Each search counts as one more target, so trying addresses one after another raises the alert too. */
  private recordLookup(
    tx: BackofficeTransaction,
    { actor, purpose, lookup, matches }: CodeMailLookupView & { lookup: 'MEMBER' | 'CODE_MAIL' },
  ): Promise<boolean> {
    return this.write(tx, actor, {
      targetType: 'USER_ACCOUNT',
      targetId: null,
      metadata: { purpose, lookup, matches },
    });
  }

  /**
   * The lock lets one operator's views through one at a time, so two at once do not both count without the other. An open
   * inquiry is read again at each new message, so a target counts once however often it is read; every row stays.
   */
  private async write(
    tx: BackofficeTransaction,
    actor: AuditActor,
    row: Pick<AdminAuditRecord, 'targetType' | 'targetId' | 'metadata'>,
  ): Promise<boolean> {
    await tx.$queryRawTyped(acquireTransactionAdvisoryLock('target_view', actor.accountId));
    await this.audit.record(tx, {
      ...adminActor(actor),
      ...row,
      action: 'TARGET_VIEW',
      result: 'SUCCEEDED',
    });
    // The row just written takes the transaction's clock as `occurredAt`, the same clock this reads.
    const now = await transactionNow(tx);
    const opened = await tx.adminAuditEvent.groupBy({
      by: ['targetType', 'targetId'],
      where: {
        actorAccountId: actor.accountId,
        action: 'TARGET_VIEW',
        occurredAt: { gt: new Date(now.getTime() - BULK_TARGET_VIEW_WINDOW_MS) },
      },
      _count: { _all: true },
    });
    const targets = opened.reduce(
      (sum, { targetId, _count }) => sum + (targetId === null ? _count._all : 1),
      0,
    );
    return targets > BULK_TARGET_VIEW_LIMIT;
  }
}
