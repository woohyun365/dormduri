import type { Prisma } from '@repo/database/client';
import { findMemberWithdrawnAt } from '#user/members/context/member-context.reader.js';

/**
 * Asks for a retention hold when the member a report names has already withdrawn (data-retention.md DR-R7). It runs in
 * the report intake transaction: a withdrawal at the same time either sees the open report or is seen here. The user API
 * role only inserts requests, so the write returns no row.
 */
export async function requestHoldForWithdrawnTargetTx(
  tx: Pick<Prisma.TransactionClient, 'userAccount' | 'safetyRetentionRequest'>,
  input: { reportCaseId: string; targetUserId: string | null; requestedAt: Date },
): Promise<void> {
  if (input.targetUserId === null || !(await findMemberWithdrawnAt(tx, input.targetUserId))) {
    return;
  }
  await tx.safetyRetentionRequest.createMany({
    data: [
      {
        kind: 'HOLD_PLACE',
        targetUserId: input.targetUserId,
        reportCaseId: input.reportCaseId,
        requestedAt: input.requestedAt,
      },
    ],
  });
}
