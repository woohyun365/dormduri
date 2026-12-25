import type { Logger } from '@nestjs/common';
import type { BackgroundJobLock } from '#platform/background-jobs/background-job-lock.service.js';
import { drainBackgroundJob } from '#platform/background-jobs/background-job-metrics.service.js';

// Inside the compose stop_grace_period (30s), leaving time for the remaining shutdown hooks.
export const SHUTDOWN_SWEEP_DRAIN_TIMEOUT_MS = 20_000;

/**
 * Keeps one scheduled run of a sweep at a time in this instance, only while the instance holds the background job
 * lock, and lets shutdown wait for the run in progress.
 * Manual runs do not pass through the gate.
 */
export class ScheduledSweepGate {
  private running = false;
  private closingState = false;
  private active: Promise<void> | null = null;

  constructor(
    private readonly label: string,
    private readonly logger: Pick<Logger, 'warn'>,
    private readonly lock: BackgroundJobLock,
  ) {}

  get closing(): boolean {
    return this.closingState;
  }

  /** Starts `work` unless the gate is closing, a scheduled run is still in progress or another API runs the jobs. */
  enter(work: () => Promise<void>): Promise<void> {
    if (this.closingState || this.running || !this.lock.canStart()) {
      return Promise.resolve();
    }

    this.running = true;
    const run = work().finally(() => {
      this.running = false;
      this.active = null;
    });
    this.active = run;
    this.lock.track(run);
    return run;
  }

  /** Refuses later runs from now on. */
  markClosing(): void {
    this.closingState = true;
  }

  /** Waits for the scheduled run in progress, up to the shutdown limit; it is not cancelled. */
  async drain(): Promise<void> {
    const run = this.active;
    if (run && !(await drainBackgroundJob(run, SHUTDOWN_SWEEP_DRAIN_TIMEOUT_MS))) {
      this.logger.warn(
        `${this.label} still running after ${SHUTDOWN_SWEEP_DRAIN_TIMEOUT_MS}ms shutdown wait.`,
      );
    }
  }
}
