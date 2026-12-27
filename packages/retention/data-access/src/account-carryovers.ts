import type { Prisma } from '@repo/database/client';

/**
 * The accounts whose record goes on in this one: withdrawn before, signed up again with the same email, and still kept
 * (data-retention.md DR-R27). The caller names only those with something to show.
 */
export async function findCarriedAccountIds(
  client: Pick<Prisma.TransactionClient, 'accountCarryover'>,
  userId: string,
  now: Date,
): Promise<string[]> {
  // One row per withdrawn account, so the group is the row. `findMany` would read `id` too, which the backoffice role may
  // not (packages/database/prisma/role-grants).
  const carryovers = await client.accountCarryover.groupBy({
    by: ['withdrawnUserId'],
    where: { currentUserId: userId, keepUntil: { gt: now } },
  });
  return carryovers.map(({ withdrawnUserId }) => withdrawnUserId);
}
