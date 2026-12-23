import type { Prisma } from '@repo/database/client';
import type {
  RetainedVaultObjectTarget,
  RetentionAccessReason,
  RetentionAccessResult,
  RetentionAccessTargetType,
} from '@repo/database/enums';
import type { BackofficeTransaction } from '../platform/database/backoffice-prisma.js';
import { addMs, DAY_MS } from '../platform/time/clock.js';

/** Access log rows are disposed three years after they are written (data-retention.md DR-R5). */
const ACCESS_LOG_RETENTION_MS = 3 * 365 * DAY_MS;

export interface AccessLogRequest {
  readonly id: string;
  readonly targetType: RetentionAccessTargetType;
  readonly targetIds: readonly string[];
  readonly reason: RetentionAccessReason;
}

/**
 * One access log row per target: the target, the reason code, the result and the ids of the approval request and the audit
 * row, which alone name the operator and the evidence document (OA-R11).
 */
export function accessLogRows(input: {
  readonly request: Omit<AccessLogRequest, 'targetIds'>;
  readonly auditEventId: string;
  readonly targets: readonly { readonly id: string; readonly result: RetentionAccessResult }[];
  readonly vaultTargets: ReadonlyMap<string, RetainedVaultObjectTarget>;
  readonly disclosedItems?: readonly string[];
  readonly now: Date;
}): Prisma.RetentionAccessLogCreateManyInput[] {
  const { request } = input;
  const identity = request.targetType === 'IDENTITY_ANCHOR';
  return input.targets.map(({ id, result }) => ({
    targetType: request.targetType,
    ...(identity
      ? { retainedIdentityId: id }
      : { retainedVaultObjectId: id, vaultTarget: input.vaultTargets.get(id) ?? null }),
    accessReason: request.reason,
    adminAuditEventId: input.auditEventId,
    adminApprovalRequestId: request.id,
    result,
    ...(identity && result !== 'DENIED' && input.disclosedItems
      ? { disclosedFields: [...input.disclosedItems] }
      : {}),
    createdAt: input.now,
    logRetentionHoldUntil: addMs(input.now, ACCESS_LOG_RETENTION_MS),
  }));
}

/** The kind of each vault object; one that is already disposed has none. */
export async function vaultTargetsOf(
  tx: BackofficeTransaction,
  targetType: RetentionAccessTargetType,
  ids: readonly string[],
): Promise<ReadonlyMap<string, RetainedVaultObjectTarget>> {
  if (targetType !== 'VAULT_OBJECT') {
    return new Map();
  }
  const rows = await tx.retainedVaultObject.findMany({
    where: { id: { in: [...ids] } },
    select: { id: true, target: true },
  });
  return new Map(rows.map((row) => [row.id, row.target]));
}
