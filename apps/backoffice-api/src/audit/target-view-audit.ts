import type { AdminAuditTargetType } from '@repo/database/enums';
import { getCurrentTimestamp } from '@repo/database/sql';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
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

/**
 * Target-view audit for routes whose response holds content class columns (OA-R12). The route calls it inside the
 * transaction that reads the target and answers only after it returns: a failed audit write rolls the read back and the
 * route answers with an error (OA-R7). It then counts the operator's views in the last hour on the database clock and
 * counts every view past the limit as a security event; the alert carries no account, the audit list names it.
 */
export class TargetViewAudit {
  constructor(
    private readonly audit: AdminAuditWriter,
    private readonly metrics: BackofficeMetrics,
  ) {}

  async record(tx: BackofficeTransaction, view: TargetView): Promise<void> {
    await this.audit.record(tx, {
      ...adminActor(view.actor),
      action: 'TARGET_VIEW',
      targetType: view.targetType,
      targetId: view.targetId,
      result: 'SUCCEEDED',
      metadata: { purpose: view.purpose },
    });
    // The row just written takes the transaction's clock as `occurredAt`, the same clock this reads.
    const [clock] = await tx.$queryRawTyped(getCurrentTimestamp());
    if (typeof clock?.epochSeconds !== 'number' || !Number.isFinite(clock.epochSeconds)) {
      throw new Error('database clock is unavailable');
    }
    const views = await tx.adminAuditEvent.count({
      where: {
        actorAccountId: view.actor.accountId,
        action: 'TARGET_VIEW',
        occurredAt: { gt: new Date(clock.epochSeconds * 1_000 - BULK_TARGET_VIEW_WINDOW_MS) },
      },
    });
    if (views > BULK_TARGET_VIEW_LIMIT) {
      this.metrics.securityEvent('bulk_target_view');
    }
  }
}
