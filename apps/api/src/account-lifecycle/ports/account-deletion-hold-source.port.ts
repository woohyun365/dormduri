import type { Prisma } from '@repo/database/client';

export interface AccountDeletionHoldSourceInput {
  userId: string;
  // Start of the enforcement record window (deletion time minus the retention decision window).
  since: Date;
  deletedAt: Date;
}

// Account deletion hold source (data-retention.md DR-R7): an owner outside the account modules answers,
// inside the deletion transaction, whether one of its records holds the deleting user's identity.
// Account-lifecycle owns this port; source domains import only this file and implement it.
export interface AccountDeletionHoldSource {
  hasHoldRecordTx(
    tx: Prisma.TransactionClient,
    input: AccountDeletionHoldSourceInput,
  ): Promise<boolean>;
}
