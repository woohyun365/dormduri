import type { Prisma } from '@repo/database/client';
import { RESTRICTING_SANCTION_KINDS } from '@repo/safety-util';
import type { AccountDeletionHoldSource } from '../../../account-lifecycle/ports/account-deletion-hold-source.port.js';

// Account deletion hold source: the deleting user has a warning or a heavier sanction made at or after `since` or
// still in force at `deletedAt`, or a content measure made at or after `since` that hid or deleted a text or replaced
// the nickname. Feedback, a revoked sanction and a restored text or nickname hold nothing (data-retention.md DR-R7).
export async function hasLedgerEnforcementRecordTx(
  tx: Pick<Prisma.TransactionClient, 'sanction' | 'contentMeasure'>,
  input: { userId: string; since: Date; deletedAt: Date },
): Promise<boolean> {
  const sanction = await tx.sanction.findFirst({
    where: {
      targetUserId: input.userId,
      kind: { not: 'FEEDBACK' },
      revokedAt: null,
      OR: [
        { createdAt: { gte: input.since } },
        {
          kind: { in: [...RESTRICTING_SANCTION_KINDS] },
          OR: [{ endsAt: null }, { endsAt: { gt: input.deletedAt } }],
        },
      ],
    },
    select: { id: true },
  });
  if (sanction) return true;

  const measure = await tx.contentMeasure.findFirst({
    where: {
      targetUserId: input.userId,
      status: { in: ['HIDDEN', 'DELETED'] },
      createdAt: { gte: input.since },
    },
    select: { id: true },
  });
  return measure !== null;
}

export const ledgerEnforcementDeletionHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasLedgerEnforcementRecordTx(tx, input),
};
