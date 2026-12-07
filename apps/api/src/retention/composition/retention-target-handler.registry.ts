import { Injectable } from '@nestjs/common';
import type { ArchiveJobTarget, RetentionReviewJobTarget } from '@repo/database/enums';
import type {
  ArchiveDeletionJobHandler,
  ArchiveDeletionJobHandlers,
} from '../archive-jobs/archive-job.types.js';
import type {
  RetentionReviewJobHandler,
  RetentionReviewJobHandlers,
} from '../review-jobs/retention-review-job.types.js';

// Retention participation port: modules whose rows go to the retained vault register their archive and
// review handlers here at bootstrap, so retention runs them without importing feature domains.
@Injectable()
export class RetentionTargetHandlerRegistry {
  private readonly archive: Partial<Record<ArchiveJobTarget, ArchiveDeletionJobHandler>> = {};
  private readonly review: Partial<Record<RetentionReviewJobTarget, RetentionReviewJobHandler>> =
    {};

  registerArchiveHandler(target: ArchiveJobTarget, handler: ArchiveDeletionJobHandler): void {
    if (this.archive[target]) {
      throw new Error(`[RetentionTargetHandlerRegistry] duplicate archive handler: ${target}`);
    }
    this.archive[target] = handler;
  }

  registerReviewHandler(
    target: RetentionReviewJobTarget,
    handler: RetentionReviewJobHandler,
  ): void {
    if (this.review[target]) {
      throw new Error(`[RetentionTargetHandlerRegistry] duplicate review handler: ${target}`);
    }
    this.review[target] = handler;
  }

  archiveHandlers(): ArchiveDeletionJobHandlers {
    return this.archive;
  }

  reviewHandlers(): RetentionReviewJobHandlers {
    return this.review;
  }
}
