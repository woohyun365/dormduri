import type { Prisma } from '@repo/database/client';
import { setTransactionStatementTimeout } from '@repo/database/sql';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import type { RetentionDisposalTaskRun } from './ports/retention-sweep.port.js';

/** The most rows one batch deletes. */
export const RETENTION_DISPOSAL_BATCH_LIMIT = 500;
/** Each statement of a batch transaction stops after this. */
export const RETENTION_DISPOSAL_STATEMENT_TIMEOUT_MS = 10_000;
/** One task repeats batches until nothing is due or this much time has passed. */
export const RETENTION_DISPOSAL_TASK_TIME_LIMIT_MS = 10_000;
// Prisma ends an interactive transaction after this; it outlasts the statement timeout of the batch.
const BATCH_TRANSACTION_TIMEOUT_MS = RETENTION_DISPOSAL_STATEMENT_TIMEOUT_MS + 5_000;

export interface RetentionWorkerTransactions {
  $transaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { timeout?: number },
  ): Promise<T>;
}

export interface SerializableRetentionTransactions {
  runSerializableTransaction<T>(
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    maxRetries?: number,
    options?: { timeoutMs?: number },
  ): Promise<T>;
}

export async function runRetentionDisposalTask(
  worker: RetentionWorkerTransactions,
  task: RetentionDisposalTask,
  input: { now: Date; runDeadlineMs: number; clock?: () => number },
): Promise<RetentionDisposalTaskRun> {
  const clock = input.clock ?? Date.now;
  const taskDeadlineMs = Math.min(
    clock() + RETENTION_DISPOSAL_TASK_TIME_LIMIT_MS,
    input.runDeadlineMs,
  );
  let disposedCount = 0;
  let batchCount = 0;
  let stoppedBy: RetentionDisposalTaskRun['stoppedBy'] = 'drained';

  for (;;) {
    if (clock() >= taskDeadlineMs) {
      stoppedBy = 'time-limit';
      break;
    }
    const deleted = await inRetentionBatchTransaction(worker, (tx) =>
      task.disposeBatch({ tx, now: input.now, limit: RETENTION_DISPOSAL_BATCH_LIMIT }),
    );
    batchCount += 1;
    disposedCount += deleted;
    if (deleted < RETENTION_DISPOSAL_BATCH_LIMIT) {
      break;
    }
  }

  const oldestDueAt = await findRetentionDisposalOldestDueAt(worker, task, input.now);
  return {
    disposedCount,
    batchCount,
    oldestDueAt: oldestDueAt?.toISOString() ?? null,
    stoppedBy,
  };
}

export function findRetentionDisposalOldestDueAt(
  worker: RetentionWorkerTransactions,
  task: RetentionDisposalTask,
  now: Date,
): Promise<Date | null> {
  return inRetentionBatchTransaction(worker, (tx) => task.findOldestDueAt({ tx, now }));
}

/** Null for a task that has no such rows to report. */
export function countRetentionClockNotStarted(
  worker: RetentionWorkerTransactions,
  task: RetentionDisposalTask,
  now: Date,
): Promise<number | null> {
  const count = task.countClockNotStarted?.bind(task);
  return count
    ? inRetentionBatchTransaction(worker, (tx) => count({ tx, now }))
    : Promise.resolve(null);
}

// The statement timeout is set inside the transaction only (is_local), so the pooled connection that the
// withdrawal and archive work also use goes back without it.
export function inRetentionBatchTransaction<T>(
  worker: RetentionWorkerTransactions,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return worker.$transaction((tx) => withStatementTimeout(tx, work), {
    timeout: BATCH_TRANSACTION_TIMEOUT_MS,
  });
}

/** The same limits for work that must not overlap a Serializable transaction unseen; a conflict runs `work` again. */
export function inSerializableRetentionTransaction<T>(
  worker: SerializableRetentionTransactions,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return worker.runSerializableTransaction((tx) => withStatementTimeout(tx, work), undefined, {
    timeoutMs: BATCH_TRANSACTION_TIMEOUT_MS,
  });
}

async function withStatementTimeout<T>(
  tx: Prisma.TransactionClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  await tx.$queryRawTyped(
    setTransactionStatementTimeout(String(RETENTION_DISPOSAL_STATEMENT_TIMEOUT_MS)),
  );
  return work(tx);
}
