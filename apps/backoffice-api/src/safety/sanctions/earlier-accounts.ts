import { findCarriedAccountIds } from '@repo/retention-data-access';
import { readCountedMeasures, type CountedMeasures } from '@repo/safety-data-access';
import { sanctionNoticeStatus } from '@repo/safety-util';
import type { BackofficeEarlierAccountsResponse } from '@repo/shared/backoffice';
import type { BackofficeTransaction } from '#platform/database/backoffice-prisma.js';

type EarlierMeasure = BackofficeEarlierAccountsResponse['accounts'][number]['measures'][number];

/**
 * The accounts the member had before with a measure that counts (incident-enforcement.md IE-R10). An account without one is
 * left out here, so no answer names it.
 */
export async function readEarlierAccounts(
  tx: BackofficeTransaction,
  userId: string,
  now: Date,
): Promise<readonly CountedMeasures[]> {
  const accountIds = await findCarriedAccountIds(tx, userId, now);
  return accountIds.length === 0 ? [] : readCountedMeasures(tx, accountIds, now);
}

/** Kinds, states and times only (operator-access.md OA-R12). The caller records the view in the same transaction. */
export async function readEarlierAccountRecord(
  tx: BackofficeTransaction,
  userId: string,
  now: Date,
): Promise<BackofficeEarlierAccountsResponse> {
  const earlier = await readEarlierAccounts(tx, userId, now);
  if (earlier.length === 0) return { accounts: [] };
  const withdrawn = await tx.userAccount.findMany({
    where: { id: { in: earlier.map((account) => account.userId) } },
    orderBy: [{ deletedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, deletedAt: true },
  });
  return {
    accounts: withdrawn.flatMap(({ id, deletedAt }) => {
      const account = earlier.find((candidate) => candidate.userId === id);
      return account && deletedAt
        ? [{ userId: id, withdrawnAt: deletedAt.toISOString(), measures: listed(account, now) }]
        : [];
    }),
  };
}

function listed({ sanctions, contentMeasures }: CountedMeasures, now: Date): EarlierMeasure[] {
  return [
    ...sanctions.map(({ kind, startsAt, endsAt, revokedAt, createdAt }) => ({
      createdAt,
      measure: {
        record: 'SANCTION' as const,
        kind,
        // A warning limits nothing and has no end, so it stands.
        state:
          kind === 'WARNING'
            ? ('ACTIVE' as const)
            : sanctionNoticeStatus({ kind, endsAt, revokedAt }, now),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
      },
    })),
    ...contentMeasures.map(({ targetType, status, hiddenAt, closedAt, createdAt }) => ({
      createdAt,
      measure: {
        record: 'CONTENT_MEASURE' as const,
        targetType,
        state: status,
        startsAt: hiddenAt.toISOString(),
        closedAt: closedAt?.toISOString() ?? null,
      },
    })),
  ]
    .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
    .map(({ measure }) => measure);
}
