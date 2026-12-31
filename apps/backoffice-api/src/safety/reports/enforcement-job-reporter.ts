import type { BackofficeLogger } from '#platform/observability/backoffice-logger.js';
import type {
  BackofficeMetrics,
  EnforcementJobName,
} from '#platform/observability/backoffice-metrics.js';
import { errorName } from '#platform/observability/error-name.js';

/** Runs one item of a job. A failure is counted and the job goes on with the next item. */
type AttemptItem = (item: () => Promise<void>) => Promise<void>;

/**
 * What the enforcement jobs share: a run that finished every item sets the time of the last success, and one that did
 * not leaves it, so the alert sees a job that keeps failing. Only counts and error types are logged.
 */
export class EnforcementJobReporter {
  constructor(
    private readonly metrics: BackofficeMetrics,
    private readonly logger: BackofficeLogger,
  ) {}

  /** `work` returns the database time it started from. */
  async run(job: EnforcementJobName, work: (attempt: AttemptItem) => Promise<Date>): Promise<void> {
    const errors: string[] = [];
    const record = (error: unknown) => errors.push(errorName(error));
    let startedAt: Date | null = null;
    try {
      startedAt = await work((item) => item().catch((error: unknown) => void record(error)));
    } catch (error) {
      record(error);
    }
    if (startedAt !== null && errors.length === 0) {
      this.metrics.enforcementJobSucceeded(job, startedAt);
      return;
    }
    // The driver message can carry connection details, so only the error types are logged.
    this.logger.event('error', 'backoffice_enforcement_job_failed', {
      job,
      failures: errors.length,
      errors: [...new Set(errors)].join(','),
    });
  }
}
