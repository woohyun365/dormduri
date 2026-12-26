import type { Prisma } from '@repo/database/client';
import type { RetentionCaseReason } from '@repo/database/enums';

// The withdrawal opens the anchor's own case with the anchor itself as the source; every other case adds a hold later.
function isSnapshotCase(
  retentionCase: { sourceTable: string | null; sourceId: string | null },
  retainedIdentityId: string,
): boolean {
  return (
    retentionCase.sourceTable === 'RetainedIdentity' &&
    retentionCase.sourceId === retainedIdentityId
  );
}

/**
 * The reason and end an archived copy takes from the anchor: those of the withdrawal, so a hold added later never becomes
 * the copy's own (see {@link loadAddedIdentityHoldsTx}). Once the withdrawal's hold is released, the release time is the
 * end, and a copy archived after it does not outlive the anchor.
 */
export async function loadRetainedIdentityForCaseTx(
  tx: Prisma.TransactionClient,
  retainedIdentityId: string,
) {
  const retainedIdentity = await tx.retainedIdentity.findUnique({
    where: { id: retainedIdentityId },
    select: {
      holds: {
        select: {
          holdReason: true,
          holdUntil: true,
          releasedAt: true,
          createdAt: true,
          retentionCase: {
            select: {
              legalHoldReason: true,
              sourceTable: true,
              sourceId: true,
            },
          },
        },
      },
    },
  });
  if (!retainedIdentity) {
    throw new Error('IDENTITY_ANCHOR_NOT_FOUND');
  }

  const hold =
    retainedIdentity.holds.find(({ retentionCase }) =>
      isSnapshotCase(retentionCase, retainedIdentityId),
    ) ?? selectCanonicalIdentityHold(retainedIdentity.holds.filter((one) => !one.releasedAt));
  if (!hold) {
    throw new Error('IDENTITY_ANCHOR_HOLD_NOT_FOUND');
  }

  return {
    retentionCaseReason: hold.holdReason,
    retentionHoldUntil: hold.releasedAt ?? hold.holdUntil,
    legalHoldReason: hold.retentionCase.legalHoldReason,
  };
}

/**
 * The holds that a report or an approved request added to the anchor and nobody released. Every vault object of the
 * anchor takes them over under the same case.
 */
export async function loadAddedIdentityHoldsTx(
  tx: Prisma.TransactionClient,
  retainedIdentityId: string,
) {
  const holds = await tx.retainedIdentityHold.findMany({
    where: { retainedIdentityId, releasedAt: null },
    orderBy: { id: 'asc' },
    select: {
      retentionCaseId: true,
      holdReason: true,
      holdUntil: true,
      retentionCase: { select: { sourceTable: true, sourceId: true } },
    },
  });
  return holds.filter(({ retentionCase }) => !isSnapshotCase(retentionCase, retainedIdentityId));
}

export type AddedIdentityHold = Awaited<ReturnType<typeof loadAddedIdentityHoldsTx>>[number];

function selectCanonicalIdentityHold<
  Hold extends { holdReason: RetentionCaseReason; createdAt: Date },
>(holds: Hold[]): Hold | undefined {
  return [...holds].sort((left, right) => {
    const priorityDelta =
      retentionHoldPriority(left.holdReason) - retentionHoldPriority(right.holdReason);
    if (priorityDelta !== 0) {
      return priorityDelta;
    }
    return right.createdAt.getTime() - left.createdAt.getTime();
  })[0];
}

function retentionHoldPriority(reason: string) {
  switch (reason) {
    case 'LEGAL_HOLD':
      return 0;
    case 'ADMIN_MANUAL':
      return 1;
    case 'DISPUTE_RESPONSE':
      return 2;
    case 'REPORT_REVIEW':
      return 3;
    case 'ENFORCEMENT_RECORD':
      return 4;
    case 'ACCOUNT_DELETION':
      return 5;
    default:
      return 99;
  }
}
