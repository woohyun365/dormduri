import type { RetentionSweepPort } from '../../retention/application/ports/retention-sweep.port.js';
import type { RetentionDisposalTask } from '../../retention/disposal/retention-disposal-task.js';
import type {
  RetentionSweepStepResults,
  RetentionSweepTaskName,
} from '../retention-sweep.types.js';
import type { SweepTask } from '../sweep-task-runner.js';

function step<TName extends keyof RetentionSweepStepResults>(
  name: TName,
  run: (now: Date) => Promise<RetentionSweepStepResults[TName]>,
): SweepTask<TName, RetentionSweepStepResults[TName]> {
  return { name, run };
}

/**
 * The retention sweep in run order: archive jobs first, then the disposal tasks the data owners hand over.
 * Retention core runs every one of them with its retention_worker connection.
 */
export function buildRetentionSweepTasks(
  retentionSweep: RetentionSweepPort,
  disposalTasks: readonly RetentionDisposalTask[],
): SweepTask<RetentionSweepTaskName>[] {
  return [
    step('thread-retention-activation', (now) =>
      retentionSweep.activateThreadRetentionJobsForArchivedThreads(now),
    ),
    step('archive-job-retry', (now) => retentionSweep.retryDueDeletionArchiveJobs(now)),
    step('retained-identity-disposal', (now) =>
      retentionSweep.disposeExpiredRetainedIdentities(now),
    ),
    step('retention-review-job-retry', (now) => retentionSweep.retryDueRetentionReviewJobs(now)),
    step('retention-access-log-disposal', (now) =>
      retentionSweep.disposeDueRetentionAccessLogs(now),
    ),
    ...disposalTasks.map((task): SweepTask<RetentionSweepTaskName> => ({
      name: task.name,
      run: (now, runDeadlineMs) => retentionSweep.runDisposalTask(task, now, runDeadlineMs),
      observeDisabled: (now) => retentionSweep.observeDisposalTask(task, now),
    })),
  ];
}
