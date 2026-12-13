import { Injectable } from '@nestjs/common';
import { RetentionWorkerPrismaService } from '../../platform/database/prisma.service.js';
import {
  activateThreadRetentionJobsForArchivedThreads,
  retryDueArchiveJobs,
} from '../archive-jobs/archive-job-runner.service.js';
import { disposeDueRetentionAccessLogs } from '../access-logs/retention-access-log-disposal.service.js';
import { disposeExpiredRetainedIdentities } from '../retained-identities/retained-identity-disposal.service.js';
import { retryDueRetentionReviewJobs } from '../review-jobs/retention-review-job-runner.service.js';
import { RetentionTargetHandlerRegistry } from '../composition/retention-target-handler.registry.js';
import type { RetentionDisposalTask } from '../disposal/retention-disposal-task.js';
import {
  RetentionObservabilityService,
  retentionOverdueSeconds,
} from '../observability/retention-observability.service.js';
import type { RetentionDisposalTaskRun, RetentionSweepPort } from './ports/retention-sweep.port.js';
import {
  findRetentionDisposalOldestDueAt,
  runRetentionDisposalTask,
} from './retention-disposal-runner.js';

/**
 * Retention core side of the retention sweep. It is the one place outside the withdrawal transaction that holds
 * the retention_worker connection: archive jobs run here, and disposal tasks get a batch transaction from here.
 */
@Injectable()
export class RetentionSweepService implements RetentionSweepPort {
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

  disposeExpiredRetainedIdentities(now: Date) {
    return disposeExpiredRetainedIdentities(this.retentionWorkerPrisma, now);
  }

  retryDueRetentionReviewJobs(now: Date) {
    return retryDueRetentionReviewJobs(
      this.retentionWorkerPrisma,
      now,
      this.targetHandlers.reviewHandlers(),
    );
  }

  disposeDueRetentionAccessLogs(now: Date) {
    return disposeDueRetentionAccessLogs(this.retentionWorkerPrisma, now);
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
  }

  async emitSweepSnapshot(now: Date, durationMs: number): Promise<void> {
    await this.observability.emitSweep({ prisma: this.retentionWorkerPrisma, now, durationMs });
  }
}
