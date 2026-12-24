import {
  applyMemberRestriction,
  findEndedSuspensionUserIds,
  type SessionEndSignal,
} from '@repo/account-data-access';
import {
  findEndedSuspensionHoldUserIds,
  readMemberRestriction,
  releaseEndedSuspensionHolds,
} from '@repo/safety-data-access';
import type { BackofficeRuntimePrisma } from '../platform/database/backoffice-prisma.js';
import { transactionNow } from '../platform/database/transaction-now.js';
import type { EnforcementJobReporter } from './enforcement-job-reporter.js';

export const ENDED_SUSPENSIONS_INTERVAL_MS = 5 * 60 * 1_000;

/**
 * Ends the suspensions that have run out: the member shows again in the season and the account goes to the state the
 * other sanctions in force call for, so another restriction stays. A member who has withdrawn keeps the account as it
 * is. Nobody is notified. Each member is one transaction, and one that fails leaves the others to end.
 */
export class EndedSuspensions {
  constructor(
    private readonly prisma: BackofficeRuntimePrisma,
    private readonly sessionEndSignal: SessionEndSignal,
    private readonly reporter: EnforcementJobReporter,
  ) {}

  runOnce(): Promise<void> {
    return this.reporter.run('suspension_end', async (attempt) => {
      const now = await this.prisma.databaseNow();
      const userIds = new Set([
        ...(await findEndedSuspensionHoldUserIds(this.prisma, now)),
        ...(await findEndedSuspensionUserIds(this.prisma, now)),
      ]);
      for (const userId of userIds) await attempt(() => this.endFor(userId));
      return now;
    });
  }

  /** Serializable: a decision on the same member at the same moment and this run see each other. */
  private endFor(userId: string): Promise<void> {
    return this.prisma.serializable(async (tx) => {
      const now = await transactionNow(tx);
      await releaseEndedSuspensionHolds(tx, { userId, now });
      await applyMemberRestriction(tx, {
        userId,
        restriction: await readMemberRestriction(tx, userId, now),
        operatorAuditEventId: null,
        now,
        sessionEndSignal: this.sessionEndSignal,
      });
    });
  }
}
