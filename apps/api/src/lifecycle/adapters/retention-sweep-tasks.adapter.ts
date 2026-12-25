import type { RetentionSweepPort } from '#compliance/retention/application/ports/retention-sweep.port.js';
import type { RetentionDisposalTask } from '#compliance/retention/disposal/retention-disposal-task.js';
import type { RetentionRequestTask } from '#compliance/retention/requests/retention-request-task.js';
import type {
  RetentionSweepStepResults,
  RetentionSweepTaskName,
} from '../retention-sweep.types.js';
import type { SweepTask } from '../sweep-task-runner.js';

function step<TName extends keyof RetentionSweepStepResults>(
  name: TName,
  run: (now: Date, runDeadlineMs: number) => Promise<RetentionSweepStepResults[TName]>,
): SweepTask<TName, RetentionSweepStepResults[TName]> {
  return { name, run };
}

/**
 * The retention sweep in run order: archive jobs first, then the requests other modules left, then retention core's
 * disposal tasks, then the tasks the other data owners hand over. A request may hold rows that are due, so it goes before
 * every disposal. Retention core runs every one of them with its retention_worker connection.
 */
export function buildRetentionSweepTasks(
  retentionSweep: RetentionSweepPort,
  requestTasks: readonly RetentionRequestTask[],
  ownerDisposalTasks: readonly RetentionDisposalTask[],
): SweepTask<RetentionSweepTaskName>[] {
  return [
    step('thread-retention-activation', (now) =>
      retentionSweep.activateThreadRetentionJobsForArchivedThreads(now),
    ),
    step('archive-job-retry', (now) => retentionSweep.retryDueDeletionArchiveJobs(now)),
    ...requestTasks.map((task) =>
      step(task.name, (now, runDeadlineMs) =>
        retentionSweep.runRequestTask(task, now, runDeadlineMs),
      ),
    ),
    ...[...retentionSweep.disposalTasks, ...ownerDisposalTasks].map(
      (task): SweepTask<RetentionSweepTaskName> => ({
        name: task.name,
        run: (now, runDeadlineMs) => retentionSweep.runDisposalTask(task, now, runDeadlineMs),
        observeDisabled: (now) => retentionSweep.observeDisposalTask(task, now),
      }),
    ),
  ];
}
