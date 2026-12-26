import type {
  RetentionRequestTask,
  RetentionRequestTaskRun,
} from '../requests/retention-request-task.js';
import {
  inRetentionBatchTransaction,
  inSerializableRetentionTransaction,
  type RetentionWorkerTransactions,
  type SerializableRetentionTransactions,
} from './retention-disposal-runner.js';

export type RetentionRequestTransactions = RetentionWorkerTransactions &
  SerializableRetentionTransactions;

/** The most requests one run takes; the rest wait for the next run. */
export const RETENTION_REQUEST_RUN_LIMIT = 500;

/**
 * Handles the waiting requests one Serializable transaction each: an archive job that copies the holds of the same
 * anchor to a new vault object is Serializable too, so the two cannot miss each other. A failed one is reported and left
 * for the next run, and the run throws after the others are done, so the sweep counts it as a failed task.
 */
export async function runRetentionRequestTask(
  worker: RetentionRequestTransactions,
  task: RetentionRequestTask,
  input: {
    now: Date;
    runDeadlineMs: number;
    onFailure: (id: string, error: unknown) => void;
    clock?: () => number;
  },
): Promise<RetentionRequestTaskRun> {
  const { now, onFailure } = input;
  const clock = input.clock ?? Date.now;
  const ids = await inRetentionBatchTransaction(worker, (tx) =>
    task.listWaiting({ tx, now, limit: RETENTION_REQUEST_RUN_LIMIT }),
  );
  let handledCount = 0;
  let failedCount = 0;

  for (const id of ids) {
    if (clock() >= input.runDeadlineMs) {
      break;
    }
    try {
      const preparation = task.prepare && {
        prepared: await task.prepare({
          id,
          read: (work) => inRetentionBatchTransaction(worker, work),
        }),
      };
      await inSerializableRetentionTransaction(worker, (tx) =>
        task.handle({ tx, now, id, ...preparation }),
      );
      handledCount += 1;
    } catch (error) {
      failedCount += 1;
      onFailure(id, error);
    }
  }

  if (failedCount > 0) {
    throw new Error(`[${task.name}] ${failedCount} of ${ids.length} requests failed`);
  }
  return { handledCount };
}
