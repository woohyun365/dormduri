import { Injectable, Logger } from '@nestjs/common';
import { RetentionWorkerPrismaService } from '../../platform/database/prisma.service.js';
import {
  activateThreadRetentionJobsForArchivedThreads,
  retryDueArchiveJobs,
} from '../archive-jobs/archive-job-runner.service.js';
import { RetentionTargetHandlerRegistry } from '../composition/retention-target-handler.registry.js';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import {
  RetentionObservabilityService,
  retentionOverdueSeconds,
} from '../observability/retention-observability.service.js';
import type { RetentionRequestTask } from '../requests/retention-request-task.js';
import type { RetentionDisposalTaskRun, RetentionSweepPort } from './ports/retention-sweep.port.js';
import { RETENTION_CORE_DISPOSAL_TASKS } from './retention-core-disposal.tasks.js';
import {
  countRetentionClockNotStarted,
  findRetentionDisposalOldestDueAt,
  runRetentionDisposalTask,
} from './retention-disposal-runner.js';
import { runRetentionRequestTask } from './retention-request-runner.js';

/**
 * Retention core side of the retention sweep. It is the one place outside the withdrawal transaction that holds
 * the retention_worker connection: archive jobs run here, and disposal tasks get a batch transaction from here.
 */
@Injectable()
export class RetentionSweepService implements RetentionSweepPort {
  readonly disposalTasks = RETENTION_CORE_DISPOSAL_TASKS;
  private readonly logger = new Logger(RetentionSweepService.name);

  constructor(
    private readonly retentionWorkerPrisma: RetentionWorkerPrismaService,
    private readonly targetHandlers: RetentionTargetHandlerRegistry,
    private readonly observability: RetentionObservabilityService,
  ) {}

  activateThreadRetentionJobsForArchivedThreads(now: Date) {
    return activateThreadRetentionJobsForArchivedThreads(this.retentionWorkerPrisma, now);
  }

  retryDueDeletionArchiveJobs(now: Date) {
    return retryDueArchiveJobs(
      this.retentionWorkerPrisma,
      now,
      this.targetHandlers.archiveHandlers(),
    );
  }

  runRequestTask(task: RetentionRequestTask, now: Date, runDeadlineMs: number) {
    return runRetentionRequestTask(this.retentionWorkerPrisma, task, {
      now,
      runDeadlineMs,
      onFailure: (id, error) =>
        this.logger.error(
          `Retention request failed: ${task.name} ${id}`,
          error instanceof Error ? error.stack : String(error),
        ),
    });
  }

  async runDisposalTask(
    task: RetentionDisposalTask,
    now: Date,
    runDeadlineMs: number,
  ): Promise<RetentionDisposalTaskRun> {
    const run = await runRetentionDisposalTask(this.retentionWorkerPrisma, task, {
      now,
      runDeadlineMs,
    });
    this.observability.recordDisposalTaskRun(task.name, {
      disposedCount: run.disposedCount,
      overdueSeconds: retentionOverdueSeconds(
        run.oldestDueAt === null ? null : new Date(run.oldestDueAt),
        now,
      ),
    });
    await this.recordClockNotStarted(task, now);
    return run;
  }

  async observeDisposalTask(task: RetentionDisposalTask, now: Date): Promise<void> {
    const oldestDueAt = await findRetentionDisposalOldestDueAt(
      this.retentionWorkerPrisma,
      task,
      now,
    );
    this.observability.recordDisposalTaskRun(task.name, {
      disposedCount: 0,
      overdueSeconds: retentionOverdueSeconds(oldestDueAt, now),
    });
    await this.recordClockNotStarted(task, now);
  }

  async emitSweepSnapshot(now: Date, durationMs: number): Promise<void> {
    await this.observability.emitSweep({ prisma: this.retentionWorkerPrisma, now, durationMs });
  }

  private async recordClockNotStarted(task: RetentionDisposalTask, now: Date): Promise<void> {
    const count = await countRetentionClockNotStarted(this.retentionWorkerPrisma, task, now);
    if (count !== null) {
      this.observability.recordClockNotStarted(task.name, count);
    }
  }
}
