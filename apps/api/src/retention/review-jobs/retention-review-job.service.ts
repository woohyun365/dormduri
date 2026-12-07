import type { PrismaService } from '../../platform/database/prisma.service.js';
import { retryDueRetentionReviewJobs } from './retention-review-job-runner.service.js';
import type {
  RetentionReviewJobHandlers,
  RetentionReviewJobSweepResult,
} from './retention-review-job.types.js';

export function createRetentionReviewJobOwner(
  prisma: PrismaService,
  handlers: RetentionReviewJobHandlers,
) {
  return {
    retryDueRetentionReviewJobs(now: Date): Promise<RetentionReviewJobSweepResult> {
      return retryDueRetentionReviewJobs(prisma, now, handlers);
    },
  };
}
