import type { AdminAuditTargetType } from '@repo/database/enums';
import { acquireTransactionAdvisoryLock } from '@repo/database/sql';
import type {
  BackofficeRuntimePrisma,
  BackofficeTransaction,
} from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import type { BackofficeMetrics } from '../platform/observability/backoffice-metrics.js';
import { adminActor, type AdminAuditWriter, type AuditActor } from './admin-audit-writer.js';

/** Why an operator opens a target; fixed codes only, so no free-text reason carries personal data (OA-R12). */
export const TARGET_VIEW_PURPOSES = ['SUPPORT_HANDLING', 'REPORT_REVIEW', 'APPEAL_REVIEW'] as const;
export type TargetViewPurpose = (typeof TARGET_VIEW_PURPOSES)[number];

/** Targets whose detail holds member personal data. The node that opens another kind adds it here and to the enum. */
export type TargetViewTargetType = Extract<AdminAuditTargetType, 'SUPPORT_TICKET' | 'REPORT_CASE'>;

/** One operator opening more targets than this within the window raises the bulk view alert (OA-R12). */
export const BULK_TARGET_VIEW_LIMIT = 30;
export const BULK_TARGET_VIEW_WINDOW_MS = 60 * 60 * 1_000;

export interface TargetView {
  readonly actor: AuditActor;
  readonly targetType: TargetViewTargetType;
  readonly targetId: string;
  readonly purpose: TargetViewPurpose;
}

/** Records one view in the transaction of the read. */
export type RecordTargetView = (view: TargetView) => Promise<void>;

/**
 * Target-view audit for routes whose response holds content class columns (OA-R12). The route reads the target inside
 * `open` and answers only after it returns: a failed audit write rolls the read back and the route answers with an error
 * (OA-R7). Every view past the operator's hourly limit is a security event, raised once the read has committed, so a
 * read that rolled back raises none; the alert carries no account, the audit list names it.
 */
export class TargetViewAudit {
  constructor(
    private readonly audit: AdminAuditWriter,
    private readonly metrics: BackofficeMetrics,
  ) {}

  /** Runs one read in its own transaction. `read` records each target it opens with the function it gets. */
  async open<T>(
    prisma: Pick<BackofficeRuntimePrisma, '$transaction'>,
    read: (tx: BackofficeTransaction, recordView: RecordTargetView) => Promise<T>,
  ): Promise<T> {
    let pastLimit = 0;
    const result = await prisma.$transaction((tx) =>
      read(tx, async (view) => {
        if (await this.record(tx, view)) pastLimit += 1;
      }),
    );
    for (let event = 0; event < pastLimit; event += 1) {
      this.metrics.securityEvent('bulk_target_view');
    }
    return result;
  }

  /**
   * Writes the audit row and says whether this view is past the limit; `open` raises the event after the commit. The
   * lock lets one operator's views through one at a time, so two at once do not both count without the other.
   */
  async record(tx: BackofficeTransaction, view: TargetView): Promise<boolean> {
    await tx.$queryRawTyped(acquireTransactionAdvisoryLock('target_view', view.actor.accountId));
    await this.audit.record(tx, {
      ...adminActor(view.actor),
      action: 'TARGET_VIEW',
      targetType: view.targetType,
      targetId: view.targetId,
      result: 'SUCCEEDED',
      metadata: { purpose: view.purpose },
    });
    // The row just written takes the transaction's clock as `occurredAt`, the same clock this reads.
    const now = await transactionNow(tx);
    const views = await tx.adminAuditEvent.count({
      where: {
        actorAccountId: view.actor.accountId,
        action: 'TARGET_VIEW',
        occurredAt: { gt: new Date(now.getTime() - BULK_TARGET_VIEW_WINDOW_MS) },
      },
    });
    return views > BULK_TARGET_VIEW_LIMIT;
  }
}
