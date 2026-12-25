import type { Prisma } from '@repo/database/client';
import type { RetentionCaseReason } from '@repo/database/enums';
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

/** The reasons safety records hold for, and what the release of each is called. */
const RELEASE_REASONS = {
  REPORT_REVIEW: 'REPORT_CLOSED',
  DISPUTE_RESPONSE: 'DISPUTE_RESOLVED',
  ENFORCEMENT_RECORD: 'ENFORCEMENT_REVOKED',
} as const satisfies Partial<Record<RetentionCaseReason, string>>;
type SafetyHoldReason = keyof typeof RELEASE_REASONS;

const safetyHolds = {
  releasedAt: null,
  holdReason: { in: Object.keys(RELEASE_REASONS) as SafetyHoldReason[] },
  // A hold the backoffice placed by an approval ends only by its own release.
  retentionCase: { adminApprovalRequestId: null },
} as const satisfies Prisma.RetainedIdentityHoldWhereInput &
  Prisma.RetainedVaultObjectHoldWhereInput;

const holdCase = {
  retentionCaseId: true,
  holdReason: true,
  retentionCase: { select: { sourceTable: true } },
} as const;

/**
 * Releases what reports, sanctions and appeals hold of a withdrawn member, the anchor first and then its vault objects,
 * once the caller found no reason left to keep them (data-retention.md DR-R7). A report that came after the withdrawal
 * holds them by its own case. What was there at the withdrawal shaped the withdrawal's case, and an object archived
 * meanwhile copied that reason to its own case; those cases also carry the normal withdrawal period, so they are held
 * again until its end instead of ending now.
 */
export async function releaseWithdrawnMemberReportHoldsTx(
  tx: Prisma.TransactionClient,
  input: { anchor: WithdrawnMemberAnchor; now: Date },
): Promise<void> {
  const { anchor, now } = input;
  const settle = async (
    subject: RetentionHoldSubject,
    holds: readonly {
      retentionCaseId: string;
      holdReason: RetentionCaseReason;
      retentionCase: { sourceTable: string | null };
    }[],
  ) => {
    for (const { retentionCaseId, holdReason, retentionCase } of holds) {
      await releaseRetentionHoldTx(tx, {
        subject,
        retentionCaseId,
        releaseReason: RELEASE_REASONS[holdReason as SafetyHoldReason],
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
      where: { retainedIdentityId: anchor.id, ...safetyHolds },
      orderBy: { retentionCaseId: 'asc' },
      select: holdCase,
    }),
  );
  const objects = await tx.retainedVaultObject.findMany({
    where: { subjectRetainedIdentityId: anchor.id, holds: { some: safetyHolds } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      holds: { where: safetyHolds, orderBy: { retentionCaseId: 'asc' }, select: holdCase },
    },
  });
  for (const object of objects) {
    await settle({ kind: 'retained-vault-object', id: object.id }, object.holds);
  }
}
