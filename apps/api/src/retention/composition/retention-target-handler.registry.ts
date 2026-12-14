import { Injectable } from '@nestjs/common';
import type { ArchiveJobTarget } from '@repo/database/enums';
import type {
  ArchiveDeletionJobHandler,
  ArchiveDeletionJobHandlers,
} from '../archive-jobs/archive-job.types.js';

// Retention participation port: modules whose rows go to the retained vault register their archive handlers
// here at bootstrap, so retention runs them without importing feature domains.
@Injectable()
export class RetentionTargetHandlerRegistry {
  private readonly archive: Partial<Record<ArchiveJobTarget, ArchiveDeletionJobHandler>> = {};

  registerArchiveHandler(target: ArchiveJobTarget, handler: ArchiveDeletionJobHandler): void {
    if (this.archive[target]) {
      throw new Error(`[RetentionTargetHandlerRegistry] duplicate archive handler: ${target}`);
    }
    this.archive[target] = handler;
  }

  archiveHandlers(): ArchiveDeletionJobHandlers {
    return this.archive;
  }
}
