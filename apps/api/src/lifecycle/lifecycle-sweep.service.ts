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
import { CronJob } from 'cron';
import { BackgroundJobMetricsService } from '../background-jobs/background-job-metrics.service.js';
import lifecycleConfig from './config/lifecycle.config.js';
import {
  BOUNDARY_JOB_PREFIX,
  type LifecycleBoundarySchedulePort,
} from './lifecycle-boundary-schedule.port.js';
import { createLifecycleSweepRunner } from './lifecycle-sweep-runner.js';
import { PrismaService } from '../platform/database/prisma.service.js';
import type { LifecycleSweepTaskPort } from './lifecycle-sweep-task.port.js';
import { LIFECYCLE_BOUNDARY_SCHEDULE, LIFECYCLE_SWEEP_TASKS } from './lifecycle-sweep.tokens.js';
import type { LifecycleSweepResult } from './lifecycle-sweep.types.js';
import { ScheduledSweepGate } from './scheduled-sweep-gate.js';
import { recordSweepRunMetrics } from './sweep-run-metrics.js';

const PERIODIC_INTERVAL_NAME = 'lifecycle-periodic-sweep';

export type { LifecycleSweepResult } from './lifecycle-sweep.types.js';

@Injectable()
export class LifecycleSweepService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(LifecycleSweepService.name);
  private readonly runner;
  private readonly gate = new ScheduledSweepGate('Lifecycle sweep', this.logger);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(LIFECYCLE_SWEEP_TASKS)
    lifecycleSweepTasks: readonly LifecycleSweepTaskPort[],
    @Inject(LIFECYCLE_BOUNDARY_SCHEDULE)
    private readonly boundarySchedule: LifecycleBoundarySchedulePort,
    private readonly schedulerRegistry: SchedulerRegistry,
    @Inject(lifecycleConfig.KEY)
    private readonly lifecycleSettings: ConfigType<typeof lifecycleConfig>,
    @Optional()
    private readonly backgroundJobMetrics?: BackgroundJobMetricsService,
  ) {
    this.runner = createLifecycleSweepRunner({
      prisma: this.prisma,
      tasks: lifecycleSweepTasks,
      disabledTasks: this.lifecycleSettings.disabledTasks,
      logger: this.logger,
    });
  }

  private get closing() {
    return this.gate.closing;
  }

  async onApplicationBootstrap() {
    if (this.closing || !this.lifecycleSettings.sweepEnabled) {
      return;
    }

    this.registerPeriodicInterval();
    await this.refreshBoundarySchedules();
    await this.runScheduledSweep('periodic');
  }

  async onModuleDestroy() {
    this.gate.markClosing();
    if (this.schedulerRegistry.doesExist('interval', PERIODIC_INTERVAL_NAME)) {
      this.schedulerRegistry.deleteInterval(PERIODIC_INTERVAL_NAME);
    }

    for (const jobName of this.schedulerRegistry.getCronJobs().keys()) {
      if (!jobName.startsWith(BOUNDARY_JOB_PREFIX)) {
        continue;
      }
      this.schedulerRegistry.deleteCronJob(jobName);
    }

    await this.gate.drain();
  }

  /** Manual runs (tests, operations) do not record the scheduled-run metrics. */
  async runSweep(now?: Date): Promise<LifecycleSweepResult> {
    return this.runner.runSweep(now);
  }

  async runPeriodicSweep(now?: Date): Promise<LifecycleSweepResult> {
    return this.runner.runPeriodicSweep(now);
  }

  async runBoundarySweep(now?: Date): Promise<LifecycleSweepResult> {
    return this.runner.runBoundarySweep(now);
  }

  async refreshBoundarySchedules(now?: Date) {
    if (this.closing || !this.lifecycleSettings.sweepEnabled) {
      return;
    }

    const referenceNow = now ?? (await this.prisma.getDatabaseNow());
    if (this.closing) return;
    const desiredJobs = await this.boundarySchedule.buildBoundaryJobs(referenceNow);
    if (this.closing) return;

    for (const existingName of this.schedulerRegistry.getCronJobs().keys()) {
      if (!existingName.startsWith(BOUNDARY_JOB_PREFIX)) {
        continue;
      }

      this.schedulerRegistry.deleteCronJob(existingName);
    }

    for (const job of desiredJobs) {
      const cronJob = new CronJob(job.runAt, async () => {
        try {
          await this.runScheduledSweep('boundary');
          await this.refreshBoundarySchedules();
        } finally {
          if (this.schedulerRegistry.doesExist('cron', job.name)) {
            this.schedulerRegistry.deleteCronJob(job.name);
          }
        }
      });

      this.schedulerRegistry.addCronJob(job.name, cronJob);
      cronJob.start();
    }
  }

  private registerPeriodicInterval() {
    if (this.schedulerRegistry.doesExist('interval', PERIODIC_INTERVAL_NAME)) {
      return;
    }

    const interval = setInterval(() => {
      void this.runScheduledSweep('periodic');
    }, this.lifecycleSettings.sweepIntervalMs);
    interval.unref?.();
    this.schedulerRegistry.addInterval(PERIODIC_INTERVAL_NAME, interval);
  }

  private runScheduledSweep(mode: 'periodic' | 'boundary'): Promise<void> {
    return this.gate.enter(() => this.executeScheduledSweep(mode));
  }

  private async executeScheduledSweep(mode: 'periodic' | 'boundary') {
    try {
      let result: LifecycleSweepResult;
      if (mode === 'boundary') {
        result = await this.runBoundarySweep();
      } else {
        await this.refreshBoundarySchedules();
        result = await this.runPeriodicSweep();
      }
      recordSweepRunMetrics(this.backgroundJobMetrics, 'lifecycle_sweep', result);
    } catch (error) {
      this.logger.error(
        `Lifecycle ${mode} sweep failed`,
        error instanceof Error ? error.stack : undefined,
      );
      this.backgroundJobMetrics?.recordFailed('lifecycle_sweep');
    }
  }
}
