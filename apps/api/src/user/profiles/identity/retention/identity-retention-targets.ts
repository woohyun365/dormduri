import { Injectable } from '@nestjs/common';
import type { ArchiveDeletionJobHandlers } from '#compliance/retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import { archiveAcademicIdentityAuditJob } from './academic-identity-audit-archive.handler.js';
import { archiveNicknameAuditJob } from './nickname-audit-archive.handler.js';

// Profiles' retention targets: display nickname and academic identity change audit rows.
export const IDENTITY_ARCHIVE_TARGET_HANDLERS = {
  NICKNAME_AUDIT: ({ prisma, job, now, retainedVaultOptions }) =>
    archiveNicknameAuditJob(prisma, job, now, retainedVaultOptions),
  ACADEMIC_IDENTITY_AUDIT: ({ prisma, job, now, retainedVaultOptions }) =>
    archiveAcademicIdentityAuditJob(prisma, job, now, retainedVaultOptions),
} satisfies ArchiveDeletionJobHandlers;

@Injectable()
export class IdentityRetentionTargetRegistration {
  constructor(registry: RetentionTargetHandlerRegistry) {
    registry.registerArchiveHandler(
      'NICKNAME_AUDIT',
      IDENTITY_ARCHIVE_TARGET_HANDLERS.NICKNAME_AUDIT,
    );
    registry.registerArchiveHandler(
      'ACADEMIC_IDENTITY_AUDIT',
      IDENTITY_ARCHIVE_TARGET_HANDLERS.ACADEMIC_IDENTITY_AUDIT,
    );
  }
}
