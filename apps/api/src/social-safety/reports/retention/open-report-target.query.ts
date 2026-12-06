import type { Prisma } from '@repo/database/client';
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
