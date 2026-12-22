import type { Prisma } from '@repo/database/client';
import type { RetentionTaskName } from '../catalogue/retention-catalogue.types.js';

/**
 * What one disposal step gets from the retention sweep. The sweep holds the retention_worker connection, opens
 * the transaction and sets its statement timeout, so a task never injects a database client or credential.
 */
export interface RetentionDisposalStep {
  readonly tx: Prisma.TransactionClient;
  /** Database time of the sweep run; every deadline is compared with it. */
  readonly now: Date;
}

export interface RetentionDisposalBatch extends RetentionDisposalStep {
  /** The most rows this batch may delete. */
  readonly limit: number;
}

/**
 * A disposal task of the retention catalogue (execution kind `sweep-task`). A module that owns the rows
 * implements it and the assembly root hands it to the retention sweep, which repeats batches, limits time,
 * catches errors and reports per task.
 */
export interface RetentionDisposalTask {
  readonly name: RetentionTaskName;
  /** Deletes at most `limit` rows whose deadline has passed and returns how many it deleted. */
  disposeBatch(batch: RetentionDisposalBatch): Promise<number>;
  /**
   * Deadline of the oldest row that is still due, under the conditions `disposeBatch` deletes by; null when no
   * row is due. Rows kept on purpose (an open report, a legal hold) are not due.
   */
  findOldestDueAt(step: RetentionDisposalStep): Promise<Date | null>;
  /**
   * How many rows are old but have no basis time yet, so that no deadline will ever reach them (a ticket nobody
   * closed). For a task whose basis is set by a person or another job; `findOldestDueAt` cannot see such rows.
   */
  countClockNotStarted?(step: RetentionDisposalStep): Promise<number>;
}
