import { carrySeasonWithdrawals } from '@repo/database/sql';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import type { AccountCarryoverSource } from '#user/account-lifecycle/ports/account-carryover-source.port.js';

/**
 * A member who withdrew from a season that has not ended stays out of it with the account they sign up with again
 * (docs/policies/season-participation.md, incident-enforcement.md IE-R10), whatever campus the season is of.
 */
export const seasonWithdrawalCarryoverSource: AccountCarryoverSource = {
  async hasRecordTx(tx, { userId, at }) {
    const withdrawal = await tx.seasonParticipant.findFirst({
      where: {
        userId,
        OR: [{ participantStatus: 'WITHDRAWN' }, { participationIntent: 'DECLINED' }],
        season: { seasonEndDate: { gte: toDateColumn(formatKstDate(at)) } },
      },
      select: { id: true },
    });
    return withdrawal !== null;
  },

  /** One statement, also when there is nothing to carry. */
  async carryTx(tx, { withdrawnUserIds, userId, now }) {
    await tx.$queryRawTyped(carrySeasonWithdrawals([...withdrawnUserIds], userId, now));
  },
};
