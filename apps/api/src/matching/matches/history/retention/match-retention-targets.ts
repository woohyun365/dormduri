import { Injectable } from '@nestjs/common';
import type { ArchiveDeletionJobHandlers } from '#compliance/retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import { archiveMatchHistoryJob } from './match-history-archive.handler.js';

// Matches' retention target: the deleted user's match history entries.
export const MATCH_ARCHIVE_TARGET_HANDLERS = {
  MATCH_HISTORY: ({ prisma, job, now, retainedVaultOptions }) =>
    archiveMatchHistoryJob(prisma, job, now, retainedVaultOptions),
} satisfies ArchiveDeletionJobHandlers;

@Injectable()
export class MatchRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    registry.registerArchiveHandler('MATCH_HISTORY', MATCH_ARCHIVE_TARGET_HANDLERS.MATCH_HISTORY);
  }
}
