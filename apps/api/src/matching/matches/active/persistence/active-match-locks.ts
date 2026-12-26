import type { Prisma } from '@repo/database/client';
import {
  acquireTransactionAdvisoryLock,
  lockActiveMatchRow as lockActiveMatchRowSql,
} from '@repo/database/sql';
import { matchesErrors } from '../../errors/matches.errors.js';

export async function acquireActiveMatchLock(tx: Prisma.TransactionClient, activeMatchId: string) {
  await tx.$queryRawTyped(acquireTransactionAdvisoryLock('active_match_unmatch', activeMatchId));
}

/** Locks the row and returns the database time read under the match's lock (`acquireActiveMatchLock` comes first). */
export async function lockActiveMatchRow(
  tx: Prisma.TransactionClient,
  activeMatchId: string,
): Promise<Date> {
  const [row] = await tx.$queryRawTyped(lockActiveMatchRowSql(activeMatchId));
  if (!row) {
    throw matchesErrors.activeMatchNotFound();
  }
  if (typeof row.lockedAtEpochSeconds !== 'number' || !Number.isFinite(row.lockedAtEpochSeconds)) {
    throw new Error('[ActiveMatchLocks] failed to resolve the database time of the lock');
  }
  return new Date(row.lockedAtEpochSeconds * 1_000);
}
