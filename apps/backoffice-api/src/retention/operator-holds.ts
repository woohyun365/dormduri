import type { Prisma } from '@repo/database/client';
import type { RetentionTarget } from '@repo/shared/backoffice';
import type { BackofficeDisclosurePrisma } from '../platform/database/backoffice-prisma.js';

const NOT_RELEASED = { releasedAt: null } as const;

/**
 * The cases an approved request opened that still hold something. A withdrawal or a report opens its case without a
 * request, so the backoffice neither lists nor releases it.
 */
export const OPERATOR_HOLD = {
  adminApprovalRequestId: { not: null },
  OR: [{ identityHolds: { some: NOT_RELEASED } }, { vaultHolds: { some: NOT_RELEASED } }],
} satisfies Prisma.RetentionCaseWhereInput;

export const OPERATOR_HOLD_SELECT = {
  id: true,
  reason: true,
  legalHoldReason: true,
  adminApprovalRequestId: true,
  reviewDueAt: true,
  createdAt: true,
  _count: { select: { identityHolds: { where: NOT_RELEASED } } },
  identityHolds: { where: NOT_RELEASED, take: 1, select: { holdUntil: true } },
  vaultHolds: { where: NOT_RELEASED, take: 1, select: { holdUntil: true } },
} satisfies Prisma.RetentionCaseSelect;

export type OperatorHoldRow = Prisma.RetentionCaseGetPayload<{
  select: typeof OPERATOR_HOLD_SELECT;
}>;

/** What the case names: retained identities, whose vault objects it holds with them, or vault objects alone. */
export function heldTargetType(row: OperatorHoldRow): RetentionTarget['type'] {
  return row._count.identityHolds > 0 ? 'RETAINED_IDENTITY' : 'RETAINED_VAULT_OBJECT';
}

/** Every hold of a case ends at the same time; the identities get a new end first. */
export function heldUntil(row: OperatorHoldRow): Date | null {
  return (row.identityHolds[0] ?? row.vaultHolds[0])?.holdUntil ?? null;
}

export async function findOperatorHold(
  prisma: BackofficeDisclosurePrisma,
  retentionCaseId: string,
): Promise<OperatorHoldRow | null> {
  return prisma.retentionCase.findFirst({
    where: { ...OPERATOR_HOLD, id: retentionCaseId },
    select: OPERATOR_HOLD_SELECT,
  });
}

/** The targets a request to continue the hold names again. */
export async function heldTarget(
  prisma: BackofficeDisclosurePrisma,
  row: OperatorHoldRow,
): Promise<RetentionTarget> {
  const where = { retentionCaseId: row.id, ...NOT_RELEASED };
  if (heldTargetType(row) === 'RETAINED_IDENTITY') {
    const holds = await prisma.retainedIdentityHold.findMany({
      where,
      orderBy: { retainedIdentityId: 'asc' },
      select: { retainedIdentityId: true },
    });
    return { type: 'RETAINED_IDENTITY', ids: holds.map((hold) => hold.retainedIdentityId) };
  }
  const holds = await prisma.retainedVaultObjectHold.findMany({
    where,
    orderBy: { retainedVaultObjectId: 'asc' },
    select: { retainedVaultObjectId: true },
  });
  return { type: 'RETAINED_VAULT_OBJECT', ids: holds.map((hold) => hold.retainedVaultObjectId) };
}
