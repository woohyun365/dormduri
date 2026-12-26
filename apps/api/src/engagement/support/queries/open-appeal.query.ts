import type { Prisma } from '@repo/database/client';
import { OPEN_SUPPORT_TICKET_STATUSES } from '@repo/support-data-access';
import type { AccountDeletionHoldSource } from '#user/account-lifecycle/ports/account-deletion-hold-source.port.js';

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
