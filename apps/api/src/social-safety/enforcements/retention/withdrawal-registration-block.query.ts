import type { AccountDeletionRegistrationBlockSource } from '../../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { resolveRegistrationBlock } from '../policies/registration-block.policy.js';

const BLOCKING_SANCTION_KINDS = ['SUSPENSION', 'PERMANENT_BAN'] as const;

export const safetyRegistrationBlockSource: AccountDeletionRegistrationBlockSource = {
  async findBlockTx(tx, { userId, deletedAt, reportOpen }) {
    const sanctions = await tx.sanction.findMany({
      where: {
        targetUserId: userId,
        kind: { in: [...BLOCKING_SANCTION_KINDS] },
        revokedAt: null,
        OR: [{ endsAt: null }, { endsAt: { gt: deletedAt } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, kind: true, endsAt: true },
    });
    return resolveRegistrationBlock({
      deletedAt,
      reportOpen,
      sanctions: sanctions as {
        id: string;
        kind: 'SUSPENSION' | 'PERMANENT_BAN';
        endsAt: Date | null;
      }[],
    });
  },
};
