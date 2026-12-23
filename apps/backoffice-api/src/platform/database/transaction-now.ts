import { getCurrentTimestamp } from '@repo/database/sql';
import type { BackofficeTransaction } from './backoffice-prisma.js';

/** The transaction's database time (CURRENT_TIMESTAMP), the clock publication facts use. */
export async function transactionNow(tx: BackofficeTransaction): Promise<Date> {
  const [row] = await tx.$queryRawTyped(getCurrentTimestamp());
  if (typeof row?.epochSeconds !== 'number' || !Number.isFinite(row.epochSeconds)) {
    throw new Error('database clock is unavailable');
  }
  return new Date(row.epochSeconds * 1_000);
}
