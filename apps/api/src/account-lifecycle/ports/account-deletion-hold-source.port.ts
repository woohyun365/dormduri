import type { Prisma } from '@repo/database/client';
import type { RegistrationBlock } from '../../retention/registration-blocks/registration-block.repository.js';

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

// Registration block source (incident-enforcement.md IE-R5): the owner of reports and sanctions answers, inside the
// deletion transaction, whether the deleting user's email may open a new account and, if not, until when.
export interface AccountDeletionRegistrationBlockSource {
  findBlockTx(
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      deletedAt: Date;
      // The hold sources already read this: an open report names the deleting user as its target.
      reportOpen: boolean;
    },
  ): Promise<RegistrationBlock | null>;
}
