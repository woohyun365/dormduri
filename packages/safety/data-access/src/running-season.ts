import type { Prisma } from '@repo/database/client';
import { koreaDate } from './korea-date.js';
import { findOpenParticipations } from './participant-visibility.js';

export type RunningSeasonClient = Pick<Prisma.TransactionClient, 'season' | 'seasonParticipant'>;

/**
 * The season that runs now, from the first day of its preparation to its last (docs/policies/season-lifecycle.md), under
 * which the member's records list a measure that answers no report; null while none runs. Campuses have seasons of their
 * own: the one the member takes part in comes first, then the one that ends first.
 */
export async function findRunningSeasonId(
  tx: RunningSeasonClient,
  userId: string,
  now: Date,
): Promise<string | null> {
  const today = koreaDate(now);
  const running = await tx.season.findMany({
    where: { preparationStartDate: { lte: today }, seasonEndDate: { gte: today } },
    orderBy: [{ seasonEndDate: 'asc' }, { id: 'asc' }],
    select: { id: true },
  });
  if (running.length < 2) return running[0]?.id ?? null;
  const joined = new Set(
    (await findOpenParticipations(tx, userId, now)).map(({ seasonId }) => seasonId),
  );
  return (running.find(({ id }) => joined.has(id)) ?? running[0])?.id ?? null;
}
