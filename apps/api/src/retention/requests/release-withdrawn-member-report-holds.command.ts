import type { Prisma } from '@repo/database/client';
import {
  placeRetentionHoldTx,
  releaseRetentionHoldTx,
  type RetentionHoldSubject,
} from '@repo/retention-data-access';
import { withdrawalAnchorHoldUntil } from '../retained-identities/retained-identity-decision.policy.js';

export interface WithdrawnMemberAnchor {
  readonly id: string;
  readonly deletedAt: Date;
}

/** The identity anchor of a withdrawn member; null once it is disposed. */
export function findWithdrawnMemberAnchorTx(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<WithdrawnMemberAnchor | null> {
  return tx.retainedIdentity.findUnique({
    where: { originalUserId: userId },
    select: { id: true, deletedAt: true },
  });
}

const reportHolds = {
  releasedAt: null,
  holdReason: 'REPORT_REVIEW',
  // A hold the backoffice placed by an approval ends only by its own release.
  retentionCase: { adminApprovalRequestId: null },
} as const satisfies Prisma.RetainedIdentityHoldWhereInput &
  Prisma.RetainedVaultObjectHoldWhereInput;

const holdCase = {
  retentionCaseId: true,
  retentionCase: { select: { sourceTable: true } },
} as const;

/**
 * Releases what reports hold of a withdrawn member, the anchor first and then its vault objects, once the caller found
 * no reason left to keep them (data-retention.md DR-R7). A report that came after the withdrawal holds them by its own
 * case. A report that was open at the withdrawal shaped the withdrawal's case, and an object archived meanwhile copied
 * that reason to its own case; those cases also carry the normal withdrawal period, so they are held again until its end
 * instead of ending now.
 */
export async function releaseWithdrawnMemberReportHoldsTx(
  tx: Prisma.TransactionClient,
  input: { anchor: WithdrawnMemberAnchor; now: Date },
): Promise<void> {
  const { anchor, now } = input;
  const settle = async (
    subject: RetentionHoldSubject,
    holds: readonly { retentionCaseId: string; retentionCase: { sourceTable: string | null } }[],
  ) => {
    for (const { retentionCaseId, retentionCase } of holds) {
      await releaseRetentionHoldTx(tx, {
        subject,
        retentionCaseId,
        releaseReason: 'REPORT_CLOSED',
        releasedAt: now,
      });
      if (retentionCase.sourceTable !== 'ReportCase') {
        await placeRetentionHoldTx(tx, {
          subject,
          retentionCaseId,
          holdReason: 'ACCOUNT_DELETION',
          holdUntil: withdrawalAnchorHoldUntil(anchor.deletedAt),
        });
      }
    }
  };

  await settle(
    { kind: 'retained-identity', id: anchor.id },
    await tx.retainedIdentityHold.findMany({
      where: { retainedIdentityId: anchor.id, ...reportHolds },
      orderBy: { retentionCaseId: 'asc' },
      select: holdCase,
    }),
  );
  const objects = await tx.retainedVaultObject.findMany({
    where: { subjectRetainedIdentityId: anchor.id, holds: { some: reportHolds } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      holds: { where: reportHolds, orderBy: { retentionCaseId: 'asc' }, select: holdCase },
    },
  });
  for (const object of objects) {
    await settle({ kind: 'retained-vault-object', id: object.id }, object.holds);
  }
}
