import type { Prisma } from '@repo/database/client';
import { koreaDate } from './korea-date.js';
import { findOpenParticipations } from './participant-visibility.js';

export type RunningSeasonClient = Pick<
  Prisma.TransactionClient,
  'season' | 'seasonParticipant' | 'userProfileBasics'
>;

/**
 * The season that runs for a member now, from the first day of its preparation to its last
 * (docs/policies/season-lifecycle.md), under which the member's records list a measure that answers no report. Each campus
 * has seasons of its own: the running one the member takes part in comes first, then the one of the member's campus; null
 * while neither runs, whatever runs on another campus.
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
    select: { id: true, campusCode: true },
  });
  if (running.length === 0) return null;
  const joined = new Set(
    (await findOpenParticipations(tx, userId, now)).map(({ seasonId }) => seasonId),
  );
  const own = running.find(({ id }) => joined.has(id));
  if (own) return own.id;
  const member = await tx.userProfileBasics.findUnique({
    where: { userId },
    select: { campus: true },
  });
  return running.find(({ campusCode }) => campusCode === member?.campus)?.id ?? null;
}
