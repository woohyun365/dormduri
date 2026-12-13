import type { RetentionDisposalTaskRun } from '../retention/application/ports/retention-sweep.port.js';
import type {
  ArchiveJobActivationResult,
  ArchiveJobSweepResult,
} from '../retention/archive-jobs/archive-job.types.js';
import type { RetentionTaskName } from '../retention/catalogue/retention-catalogue.types.js';
import type { SweepRunResult } from './sweep-task-runner.js';

/** Retention core steps that hold their own transactions (archive jobs). */
export interface RetentionSweepStepResults {
  'thread-retention-activation': ArchiveJobActivationResult;
  'archive-job-retry': ArchiveJobSweepResult;
}

/** Steps, then the disposal tasks of the retention catalogue (every 15 minutes). */
export type RetentionSweepTaskResults = RetentionSweepStepResults &
  Record<RetentionTaskName, RetentionDisposalTaskRun>;

export type RetentionSweepTaskName = keyof RetentionSweepTaskResults;
export type RetentionSweepResult = SweepRunResult<RetentionSweepTaskResults>;
