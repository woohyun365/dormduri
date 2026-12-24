import type { Prisma } from '@repo/database/client';
import type { AccountDeletionHoldSource } from '../../../account-lifecycle/ports/account-deletion-hold-source.port.js';
import { OPEN_REPORT_STATUSES } from '../policies/report-open-status.policy.js';

// Account deletion hold source: an open report names the deleting user as its target.
export async function hasOpenReportAgainstUserTx(
  tx: Pick<Prisma.TransactionClient, 'reportCase'>,
  userId: string,
): Promise<boolean> {
  const report = await tx.reportCase.findFirst({
    where: { targetUserId: userId, status: { in: [...OPEN_REPORT_STATUSES] } },
    select: { id: true },
  });
  return report !== null;
}

// The same for the open reports that came in before `before`.
export async function hasOpenReportReceivedBeforeTx(
  tx: Pick<Prisma.TransactionClient, 'reportCase'>,
  input: { userId: string; before: Date },
): Promise<boolean> {
  const report = await tx.reportCase.findFirst({
    where: {
      targetUserId: input.userId,
      status: { in: [...OPEN_REPORT_STATUSES] },
      createdAt: { lt: input.before },
    },
    select: { id: true },
  });
  return report !== null;
}

export const openReportDeletionHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasOpenReportAgainstUserTx(tx, input.userId),
};
