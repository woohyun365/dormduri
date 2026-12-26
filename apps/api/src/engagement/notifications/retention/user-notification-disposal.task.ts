import { disposeExpiredUserNotifications } from '@repo/database/sql';
import {
  ONE_YEAR_DAYS,
  RETENTION_DAY_MS,
} from '#compliance/retention/catalogue/retention-periods.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';

const RETENTION_MS = ONE_YEAR_DAYS * RETENTION_DAY_MS;

/**
 * Deletes notifications a year after they were read, or after they were made when nobody read them
 * (docs/policies/data-retention.md #9).
 */
export const userNotificationDisposalTask: RetentionDisposalTask = {
  name: 'user-notification',

  async disposeBatch({ tx, now, limit }) {
    const [row] = await tx.$queryRawTyped<disposeExpiredUserNotifications.Result>(
      disposeExpiredUserNotifications(
        new Date(now.getTime() - RETENTION_MS),
        limit,
        'user-notification',
        now,
      ),
    );
    return row?.deletedCount ?? 0;
  },

  async findOldestDueAt({ tx, now }) {
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    const [unread, read] = await Promise.all([
      tx.userNotification.findFirst({
        where: { createdAt: { lte: cutoff }, readAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { createdAt: true },
      }),
      tx.userNotification.aggregate({
        // A read notification was made before it was read; the creation time is the indexed range.
        where: { createdAt: { lte: cutoff }, readAt: { lte: cutoff } },
        _min: { readAt: true },
      }),
    ]);
    const bases = [unread?.createdAt, read._min.readAt].filter((basis) => basis instanceof Date);
    return bases.length === 0
      ? null
      : new Date(Math.min(...bases.map((basis) => basis.getTime())) + RETENTION_MS);
  },
};
