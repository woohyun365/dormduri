import type {
  ArchiveJobActivationResult,
  ArchiveJobSweepResult,
} from '../../archive-jobs/archive-job.types.js';
import type { RetentionAccessLogDisposalResult } from '../../access-logs/retention-access-log.types.js';
import type { RetainedIdentityDisposalResult } from '../../retained-identities/retained-identity.types.js';
import type { RetentionReviewJobSweepResult } from '../../review-jobs/retention-review-job.types.js';
import type { RetentionDisposalTask } from '../../disposal/retention-disposal-task.js';

export const RETENTION_SWEEP_PORT = Symbol('RETENTION_SWEEP_PORT');

export interface RetentionDisposalTaskRun {
  disposedCount: number;
  batchCount: number;
  /** Deadline of the oldest row still due after the run; null when none is due. */
  oldestDueAt: string | null;
  /** `drained`: no due row was left. `time-limit`: the task or run time ran out first. */
  stoppedBy: 'drained' | 'time-limit';
}

/**
 * What the retention sweep (assembled in the lifecycle module) asks retention core to run. Retention core holds
 * the retention_worker connection; callers pass a time and a disposal task, never a database client.
 */
export interface RetentionSweepPort {
  activateThreadRetentionJobsForArchivedThreads(now: Date): Promise<ArchiveJobActivationResult>;
  retryDueDeletionArchiveJobs(now: Date): Promise<ArchiveJobSweepResult>;
  disposeExpiredRetainedIdentities(now: Date): Promise<RetainedIdentityDisposalResult>;
  retryDueRetentionReviewJobs(now: Date): Promise<RetentionReviewJobSweepResult>;
  disposeDueRetentionAccessLogs(now: Date): Promise<RetentionAccessLogDisposalResult>;
  /** Repeats the task's batches until nothing is due, the task time limit or `runDeadlineMs`. */
  runDisposalTask(
    task: RetentionDisposalTask,
    now: Date,
    runDeadlineMs: number,
  ): Promise<RetentionDisposalTaskRun>;
  /** Reports how overdue the task's oldest due row is without deleting anything (a turned-off task). */
  observeDisposalTask(task: RetentionDisposalTask, now: Date): Promise<void>;
  /** Archive job gauges and alerts after a retention sweep run. */
  emitSweepSnapshot(now: Date, durationMs: number): Promise<void>;
}
