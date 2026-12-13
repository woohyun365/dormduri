import type { RetentionDisposalTaskRun } from '../retention/application/ports/retention-sweep.port.js';
import type {
  ArchiveJobActivationResult,
  ArchiveJobSweepResult,
} from '../retention/archive-jobs/archive-job.types.js';
import type { RetentionAccessLogDisposalResult } from '../retention/access-logs/retention-access-log.types.js';
import type { RetentionTaskName } from '../retention/catalogue/retention-catalogue.types.js';
import type { RetainedIdentityDisposalResult } from '../retention/retained-identities/retained-identity.types.js';
import type { RetentionReviewJobSweepResult } from '../retention/review-jobs/retention-review-job.types.js';
import type { SweepRunResult } from './sweep-task-runner.js';

/** Retention core steps that hold their own transactions (archive jobs and the older disposal steps). */
export interface RetentionSweepStepResults {
  'thread-retention-activation': ArchiveJobActivationResult;
  'archive-job-retry': ArchiveJobSweepResult;
  'retained-identity-disposal': RetainedIdentityDisposalResult;
  'retention-review-job-retry': RetentionReviewJobSweepResult;
  'retention-access-log-disposal': RetentionAccessLogDisposalResult;
}

/** Steps, then the disposal tasks of the retention catalogue (every 15 minutes). */
export type RetentionSweepTaskResults = RetentionSweepStepResults &
  Record<RetentionTaskName, RetentionDisposalTaskRun>;

export type RetentionSweepTaskName = keyof RetentionSweepTaskResults;
export type RetentionSweepResult = SweepRunResult<RetentionSweepTaskResults>;
