import type { Prisma } from '@repo/database/client';
import type { ArchiveJobTarget } from '@repo/database/enums';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { RetainedVaultOwnerOptions } from '../vault/retained-vault.service.js';

export const DEFAULT_ARCHIVE_JOB_MAX_ATTEMPTS = 5;
export const CHAT_MESSAGE_IDENTITY_REVIEW_AFTER_DAYS = 365 * 2;
export const DEFAULT_ARCHIVE_JOB_CLAIM_BATCH_SIZE = 50;
export const MAX_ARCHIVE_JOB_CLAIM_BATCH_SIZE = 100;
export const DEFAULT_ARCHIVE_JOB_CLAIM_LEASE_MS = 5 * 60 * 1000;

export const deletionArchiveJobTargets = [
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'THREAD_RETENTION',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'AUTH_SECURITY_RECORD',
] satisfies ArchiveJobTarget[];

export const archiveJobWorkItemSelect = {
  id: true,
  target: true,
  status: true,
  retainedIdentityId: true,
  userId: true,
  seasonId: true,
  participantId: true,
  matchHistoryEntryId: true,
  threadId: true,
  attemptCount: true,
  maxAttempts: true,
  nextRunAt: true,
  lastErrorCode: true,
  manualReviewRequired: true,
  payload: true,
} as const;

export type ArchiveJobWorkItem = Prisma.ArchiveJobGetPayload<{
  select: typeof archiveJobWorkItemSelect;
}>;

export interface ArchiveStorageResult {
  ok: boolean;
  errorCode?: string;
  waitingCondition?: boolean;
}

export interface ArchiveJobOwnerOptions {
  retainedVault?: RetainedVaultOwnerOptions;
}

export interface DeletionArchiveJobInput {
  retainedIdentityId: string;
  userId: string;
  deletedAt: Date;
  // HMAC auth stores for the member's address. The address itself is gone once the withdrawal commits.
  authSubjectKey: string;
}

export interface ArchiveJobSweepResult {
  processedCount: number;
  succeededCount: number;
  retryScheduledCount: number;
  manualReviewCount: number;
  waitingConditionCount: number;
}

export interface ArchiveJobActivationResult {
  activatedCount: number;
}

export interface ArchiveJobClaimOptions {
  batchSize?: number;
  claimLeaseMs?: number;
}

export interface ArchiveDeletionJobHandlerContext {
  prisma: PrismaService;
  job: ArchiveJobWorkItem;
  now: Date;
  retainedVaultOptions: RetainedVaultOwnerOptions;
}

// Retention participation port: the owner of an archive target's source rows transforms them. Each
// owner module registers its handler (`RetentionTargetHandlerRegistry`), so retention does not import
// feature domains.
export type ArchiveDeletionJobHandler = (
  context: ArchiveDeletionJobHandlerContext,
) => Promise<ArchiveStorageResult>;

export type ArchiveDeletionJobHandlers = Readonly<
  Partial<Record<ArchiveJobTarget, ArchiveDeletionJobHandler>>
>;
