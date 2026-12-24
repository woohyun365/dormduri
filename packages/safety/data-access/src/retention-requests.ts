import type { Prisma } from '@repo/database/client';

/**
 * Asks the user API to settle what a closed report left on a member who has withdrawn: the hold on the retained records
 * (data-retention.md DR-R7) and the limit on signing up again (incident-enforcement.md IE-R5). Its sweep handles both and
 * decides again from what is left. The backoffice role only inserts requests, so the write returns no row.
 */
export async function requestWithdrawnMemberSettlement(
  tx: Pick<Prisma.TransactionClient, 'safetyRetentionRequest'>,
  input: { readonly targetUserId: string; readonly reportCaseId: string; readonly now: Date },
): Promise<void> {
  const { targetUserId, reportCaseId, now } = input;
  await tx.safetyRetentionRequest.createMany({
    data: (['HOLD_RELEASE', 'BLOCK_SETTLE'] as const).map((kind) => ({
      kind,
      targetUserId,
      reportCaseId,
      requestedAt: now,
    })),
  });
}
