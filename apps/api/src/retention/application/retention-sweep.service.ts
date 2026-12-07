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
import type { RetentionSweepPort } from './ports/retention-sweep.port.js';

@Injectable()
export class RetentionSweepService implements RetentionSweepPort {
  constructor(
    private readonly retentionWorkerPrisma: RetentionWorkerPrismaService,
    private readonly targetHandlers: RetentionTargetHandlerRegistry,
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
}
