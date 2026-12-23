import type { RetentionDisposalTaskRun } from '../retention/application/ports/retention-sweep.port.js';
import type {
  ArchiveJobActivationResult,
  ArchiveJobSweepResult,
} from '../retention/archive-jobs/archive-job.types.js';
import type { RetentionTaskName } from '../retention/catalogue/retention-catalogue.types.js';
import type {
  RetentionRequestTaskName,
  RetentionRequestTaskRun,
} from '../retention/requests/retention-request-task.js';
import type { SweepRunResult } from './sweep-task-runner.js';

/** Steps before the disposal tasks: archive jobs, which hold their own transactions, and the requests of other modules. */
export type RetentionSweepStepResults = {
  'thread-retention-activation': ArchiveJobActivationResult;
  'archive-job-retry': ArchiveJobSweepResult;
} & Record<RetentionRequestTaskName, RetentionRequestTaskRun>;

/** Steps, then the disposal tasks of the retention catalogue (every 15 minutes). */
export type RetentionSweepTaskResults = RetentionSweepStepResults &
  Record<RetentionTaskName, RetentionDisposalTaskRun>;

export type RetentionSweepTaskName = keyof RetentionSweepTaskResults;
export type RetentionSweepResult = SweepRunResult<RetentionSweepTaskResults>;
