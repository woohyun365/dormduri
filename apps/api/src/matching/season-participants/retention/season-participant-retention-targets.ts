import { Injectable } from '@nestjs/common';
import type { ArchiveDeletionJobHandlers } from '#compliance/retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import { archiveSeasonProfileHistoryJob } from './season-profile-history-archive.handler.js';

// Season participants' retention target: the deleted user's season profile history.
export const SEASON_PARTICIPANT_ARCHIVE_TARGET_HANDLERS = {
  SEASON_PROFILE_HISTORY: ({ prisma, job, now, retainedVaultOptions }) =>
    archiveSeasonProfileHistoryJob(prisma, job, now, retainedVaultOptions),
} satisfies ArchiveDeletionJobHandlers;

@Injectable()
export class SeasonParticipantRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    registry.registerArchiveHandler(
      'SEASON_PROFILE_HISTORY',
      SEASON_PARTICIPANT_ARCHIVE_TARGET_HANDLERS.SEASON_PROFILE_HISTORY,
    );
  }
}
