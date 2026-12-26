import type { Prisma } from '@repo/database/client';
import { placeRetentionHoldTx, type RetentionHoldSubject } from '@repo/retention-data-access';
import { safetyRecordHoldUntil } from '../retained-identities/retained-identity-decision.policy.js';
import { ensureRetentionCaseTx } from '../vault/retention-case.repository.js';

/**
 * Holds the retained rows of a member who had already withdrawn when a report about them came in: the identity anchor and
 * the vault objects tied to it, until three years after the withdrawal (data-retention.md DR-R7). An object that an
 * archive job adds later takes its hold from the anchor. Returns false when the anchor is already gone.
 */
export async function holdWithdrawnMemberRecordsTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; reportCaseId: string },
): Promise<boolean> {
  const anchor = await tx.retainedIdentity.findUnique({
    where: { originalUserId: input.userId },
    select: { id: true, deletedAt: true },
  });
  if (!anchor) {
    return false;
  }

  // The report intake opened this case; it stays while the report exists.
  const retentionCase = await ensureRetentionCaseTx(tx, {
    reason: 'REPORT_REVIEW',
    sourceTable: 'ReportCase',
    sourceId: input.reportCaseId,
  });
  const place = (subject: RetentionHoldSubject) =>
    placeRetentionHoldTx(tx, {
      subject,
      retentionCaseId: retentionCase.id,
      holdReason: 'REPORT_REVIEW',
      holdUntil: safetyRecordHoldUntil(anchor.deletedAt),
    });

  await place({ kind: 'retained-identity', id: anchor.id });
  const objects = await tx.retainedVaultObject.findMany({
    where: { subjectRetainedIdentityId: anchor.id },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  for (const object of objects) {
    await place({ kind: 'retained-vault-object', id: object.id });
  }
  return true;
}
