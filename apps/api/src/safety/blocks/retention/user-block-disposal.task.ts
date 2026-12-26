import { disposeEndedUserBlocks } from '@repo/database/sql';
import {
  RETENTION_DAY_MS,
  THREE_YEARS_DAYS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type {
  RetentionDisposalStep,
  RetentionDisposalTask,
} from '#compliance/retention/disposal/retention-disposal-task.js';

const RETENTION_MS = THREE_YEARS_DAYS * RETENTION_DAY_MS;

/**
 * Deletes blocks three years after they ended: lifted, or one of the two members withdrew
 * (docs/policies/data-retention.md DR-R16). A block in force has no end time, so no batch takes it.
 */
export const userBlockDisposalTask: RetentionDisposalTask = {
  name: 'user-block',

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeEndedUserBlocks.Result>(
      disposeEndedUserBlocks(new Date(now.getTime() - RETENTION_MS), limit, 'user-block', now),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }: RetentionDisposalStep) {
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    const [lifted, withdrawn] = await Promise.all([
      tx.userBlock.findFirst({
        where: { unblockedAt: { lte: cutoff } },
        orderBy: [{ unblockedAt: 'asc' }, { id: 'asc' }],
        select: { unblockedAt: true },
      }),
      tx.userAccount.findFirst({
        where: {
          deletedAt: { lte: cutoff },
          OR: [{ blocksCreated: { some: {} } }, { blocksReceived: { some: {} } }],
        },
        orderBy: [{ deletedAt: 'asc' }, { id: 'asc' }],
        select: { deletedAt: true },
      }),
    ]);
    const ends = [lifted?.unblockedAt, withdrawn?.deletedAt].filter((end) => end instanceof Date);
    return ends.length === 0
      ? null
      : new Date(Math.min(...ends.map((end) => end.getTime())) + RETENTION_MS);
  },
};
