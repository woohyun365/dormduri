import type { Prisma } from '@repo/database/client';
import type { RetentionReviewJobTarget } from '@repo/database/enums';
import type { PrismaService } from '../../platform/database/prisma.service.js';

export const retentionReviewJobSelect = {
  id: true,
  target: true,
  sourceId: true,
  attemptCount: true,
  maxAttempts: true,
  payload: true,
  manualReviewRequired: true,
} as const;

export const DEFAULT_RETENTION_REVIEW_JOB_CLAIM_BATCH_SIZE = 50;
export const MAX_RETENTION_REVIEW_JOB_CLAIM_BATCH_SIZE = 100;
export const DEFAULT_RETENTION_REVIEW_JOB_CLAIM_LEASE_MS = 5 * 60 * 1000;

export type RetentionReviewJobWorkItem = Prisma.RetentionReviewJobGetPayload<{
  select: typeof retentionReviewJobSelect;
}>;

export interface RetentionReviewJobSweepResult {
  processedCount: number;
  succeededCount: number;
  retryScheduledCount: number;
  manualReviewCount: number;
  reviewedCount: number;
  minimizedCount: number;
}

export interface RetentionReviewJobHandlerContext {
  prisma: PrismaService;
  job: RetentionReviewJobWorkItem;
  now: Date;
}

export interface RetentionReviewJobHandlerResult {
  ok: boolean;
  errorCode?: string;
  reviewedCount?: number;
  minimizedCount?: number;
  rescheduleAt?: Date | null;
}

// Retention participation port: the owner of a review target's source rows reviews them. Owner modules
// register handlers (`RetentionTargetHandlerRegistry`); retention keeps only its own targets.
export type RetentionReviewJobHandler = (
  context: RetentionReviewJobHandlerContext,
) => Promise<RetentionReviewJobHandlerResult>;

export type RetentionReviewJobHandlers = Readonly<
  Partial<Record<RetentionReviewJobTarget, RetentionReviewJobHandler>>
>;

export interface RetentionReviewJobClaimOptions {
  batchSize?: number;
  claimLeaseMs?: number;
}
