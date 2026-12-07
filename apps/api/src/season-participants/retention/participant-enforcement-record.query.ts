import type { Prisma } from '@repo/database/client';
import type { AccountDeletionHoldSource } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';

// Account deletion hold source: an operator hid or deactivated one of the user's season participations
// at or after `since`.
export async function hasParticipantEnforcementRecordSinceTx(
  tx: Pick<Prisma.TransactionClient, 'seasonParticipant'>,
  input: { userId: string; since: Date },
): Promise<boolean> {
  const participant = await tx.seasonParticipant.findFirst({
    where: {
      userId: input.userId,
      OR: [{ hiddenByAdminAt: { gte: input.since } }, { deactivatedAt: { gte: input.since } }],
    },
    select: { id: true },
  });
  return participant !== null;
}

export const participantEnforcementDeletionHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasParticipantEnforcementRecordSinceTx(tx, input),
};
