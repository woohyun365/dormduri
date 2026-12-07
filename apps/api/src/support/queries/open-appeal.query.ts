import type { Prisma } from '@repo/database/client';
import type { AccountDeletionHoldSource } from '../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { OPEN_SUPPORT_TICKET_STATUSES } from '../policies/support-ticket-status.policy.js';

// Account deletion hold source: the deleting user filed an APPEAL ticket that is not yet resolved.
export async function hasOpenAppealTx(
  tx: Pick<Prisma.TransactionClient, 'supportTicket'>,
  requesterUserId: string,
): Promise<boolean> {
  const appeal = await tx.supportTicket.findFirst({
    where: {
      requesterUserId,
      category: 'APPEAL',
      status: { in: [...OPEN_SUPPORT_TICKET_STATUSES] },
    },
    select: { id: true },
  });
  return appeal !== null;
}

export const openAppealDeletionHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasOpenAppealTx(tx, input.userId),
};
