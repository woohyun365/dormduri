import type { Prisma } from '@repo/database/client';
import type { ConversationMessageTombstoneReason } from '@repo/database/enums';
import type { AccountDeletionHoldSource } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';

// Operator tombstones, as opposed to deletion retention, the sender's own removal and disposal.
const ENFORCEMENT_TOMBSTONE_REASONS = [
  'MODERATION_POLICY_VIOLATION',
  'ADMIN_ACTION',
] as const satisfies readonly ConversationMessageTombstoneReason[];

// Account deletion hold source: an operator removed a message the user sent at or after `since`.
export async function hasMessageEnforcementRecordSinceTx(
  tx: Pick<Prisma.TransactionClient, 'conversationMessage'>,
  input: { userId: string; since: Date },
): Promise<boolean> {
  const message = await tx.conversationMessage.findFirst({
    where: {
      senderParticipant: { userId: input.userId },
      tombstoneReason: { in: [...ENFORCEMENT_TOMBSTONE_REASONS] },
      tombstonedAt: { gte: input.since },
    },
    select: { id: true },
  });
  return message !== null;
}

export const messageEnforcementDeletionHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasMessageEnforcementRecordSinceTx(tx, input),
};
