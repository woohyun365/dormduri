import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { BackgroundJobLockService } from '#platform/background-jobs/background-job-lock.service.js';
import { BackgroundJobMetricsService } from '#platform/background-jobs/background-job-metrics.service.js';
import { PrismaService } from '#platform/database/prisma.service.js';
import {
  RETENTION_SWEEP_PORT,
  type RetentionSweepPort,
} from '#compliance/retention/application/ports/retention-sweep.port.js';
import lifecycleConfig from './config/lifecycle.config.js';
import {
  RETENTION_SWEEP_TASKS,
  type RetentionSweepTasksProviderValue,
} from './lifecycle-sweep.tokens.js';
import type { RetentionSweepResult, RetentionSweepTaskResults } from './retention-sweep.types.js';
import { ScheduledSweepGate } from './scheduled-sweep-gate.js';
import { recordSweepRunMetrics } from './sweep-run-metrics.js';
import { createSweepTaskRunner, type SweepRunOptions } from './sweep-task-runner.js';

const RETENTION_INTERVAL_NAME = 'retention-periodic-sweep';
export const RETENTION_SWEEP_INTERVAL_MS = 15 * 60 * 1000;
/** A run that passes this leaves its remaining tasks for the front of the next run. */
export const RETENTION_SWEEP_RUN_TIME_LIMIT_MS = 120_000;

/**
 * The retention sweep: archive jobs and the disposal tasks, every 15 minutes in this API process, apart from the
 * 5-minute lifecycle sweep so a long archive or disposal backlog does not delay state transitions.
 */
@Injectable()
export class RetentionSweepScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RetentionSweepScheduler.name);
  private readonly gate;
  private readonly runner;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(RETENTION_SWEEP_TASKS)
    tasks: RetentionSweepTasksProviderValue,
    @Inject(RETENTION_SWEEP_PORT)
    private readonly retentionSweep: RetentionSweepPort,
    private readonly schedulerRegistry: SchedulerRegistry,
    @Inject(lifecycleConfig.KEY)
    private readonly lifecycleSettings: ConfigType<typeof lifecycleConfig>,
    private readonly jobLock: BackgroundJobLockService,
    @Optional()
    private readonly backgroundJobMetrics?: BackgroundJobMetricsService,
  ) {
    this.gate = new ScheduledSweepGate('Retention sweep', this.logger, this.jobLock);
    this.runner = createSweepTaskRunner<RetentionSweepTaskResults>({
      sweep: 'retention_sweep',
      tasks,
      disabledTasks: this.lifecycleSettings.disabledTasks,
      runTimeLimitMs: RETENTION_SWEEP_RUN_TIME_LIMIT_MS,
      logger: this.logger,
    });
  }

  onApplicationBootstrap() {
    if (this.gate.closing || !this.lifecycleSettings.sweepEnabled) {
      return;
    }

    if (!this.schedulerRegistry.doesExist('interval', RETENTION_INTERVAL_NAME)) {
      const interval = setInterval(() => {
        void this.runScheduledSweep();
      }, RETENTION_SWEEP_INTERVAL_MS);
      interval.unref?.();
      this.schedulerRegistry.addInterval(RETENTION_INTERVAL_NAME, interval);
    }
    this.jobLock.join(() => void this.runScheduledSweep());
    // Not awaited: a run may take up to the run time limit and must not hold up the API start.
    void this.runScheduledSweep();
  }

  async onModuleDestroy() {
    this.gate.markClosing();
    if (this.schedulerRegistry.doesExist('interval', RETENTION_INTERVAL_NAME)) {
      this.schedulerRegistry.deleteInterval(RETENTION_INTERVAL_NAME);
    }
    await this.gate.drain();
  }

  /** Manual runs (tests, the restore replay) do not record the scheduled-run metrics. */
  async runSweep(now?: Date, options?: SweepRunOptions): Promise<RetentionSweepResult> {
    const startedAt = Date.now();
    const referenceNow = now ?? (await this.prisma.getDatabaseNow());
    const result = await this.runner.run(referenceNow, options);
    try {
      await this.retentionSweep.emitSweepSnapshot(referenceNow, Date.now() - startedAt);
    } catch (error) {
      // The archive job gauges must never fail a run whose tasks already finished.
      this.logger.error(
        'Retention sweep snapshot emission failed',
        error instanceof Error ? error.stack : String(error),
      );
    }
    return result;
  }

  private runScheduledSweep(): Promise<void> {
    return this.gate.enter(async () => {
      try {
        const result = await this.runSweep(undefined, {
          shouldContinue: () => this.jobLock.canStart(),
        });
        recordSweepRunMetrics(this.backgroundJobMetrics, 'retention_sweep', result);
      } catch (error) {
        this.logger.error(
          'Retention sweep failed',
          error instanceof Error ? error.stack : String(error),
        );
        this.backgroundJobMetrics?.recordFailed('retention_sweep');
      }
    });
  }
}
