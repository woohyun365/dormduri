import type { PrismaService } from '../../../platform/database/prisma.service.js';
import type { RetainedVaultOwnerOptions } from '../../vault/retained-vault.service.js';
import type {
  ArchiveDeletionJobHandlers,
  ArchiveJobWorkItem,
  ArchiveStorageResult,
} from '../archive-job.types.js';

// Thin dispatch of a claimed deletion archive job to the handler its source owner registered
// (`RetentionTargetHandlerRegistry`). Source row transformations stay with the owner modules.
export async function archiveDeletionJob(
  prisma: PrismaService,
  job: ArchiveJobWorkItem,
  now: Date,
  handlers: ArchiveDeletionJobHandlers,
  retainedVaultOptions: RetainedVaultOwnerOptions = {},
): Promise<ArchiveStorageResult> {
  const handler = handlers[job.target];
  if (!handler) {
    return { ok: false, errorCode: 'ARCHIVE_HANDLER_MISSING' };
  }

  return handler({ prisma, job, now, retainedVaultOptions });
}
