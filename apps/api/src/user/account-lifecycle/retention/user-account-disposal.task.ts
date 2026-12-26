import { disposeEndedUserAccounts, lockEndedUserAccounts } from '@repo/database/sql';
import {
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type {
  RetentionDisposalBatch,
  RetentionDisposalTask,
} from '#compliance/retention/disposal/retention-disposal-task.js';

const RETENTION_MS = THREE_YEARS_DAYS * RETENTION_DAY_MS;

function lockEnded({ tx, now, limit }: RetentionDisposalBatch) {
  return tx.$queryRawTyped<lockEndedUserAccounts.Result>(
    lockEndedUserAccounts(new Date(now.getTime() - RETENTION_MS), limit),
  );
}

/**
 * Deletes de-identified account rows three years after the withdrawal, once no kept record names the member
 * (docs/policies/data-retention.md DR-R15). lockEndedUserAccounts.sql alone holds that condition, so the batch and the
 * overdue age cannot differ: an account kept for another record is not overdue.
 */
export const userAccountDisposalTask: RetentionDisposalTask = {
  name: 'user-account',

  async disposeBatch(batch) {
    const accounts = await lockEnded(batch);
    if (accounts.length === 0) {
      return 0;
    }
    const [row] = await batch.tx.$queryRawTyped<disposeEndedUserAccounts.Result>(
      disposeEndedUserAccounts(
        accounts.map((account) => account.id),
        batch.now,
        'user-account',
      ),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const [oldest] = await lockEnded({ tx, now, limit: 1 });
    return oldest?.deletedAt ? new Date(oldest.deletedAt.getTime() + RETENTION_MS) : null;
  },
};
