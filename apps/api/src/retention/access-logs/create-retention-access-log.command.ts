import type {
  CreateRetentionAccessLogInput,
  RetentionAccessLogClient,
} from './retention-access-log.types.js';
import {
  RETENTION_ACCESS_LOG_RETENTION_DAYS,
  RETENTION_DAY_MS,
} from '../catalogue/retention-periods.js';

/** Writes one access or denial log; the retention sweep deletes it three years after the access. */
export async function createRetentionAccessLog(
  prisma: RetentionAccessLogClient,
  input: CreateRetentionAccessLogInput,
) {
  const createdAt = input.createdAt ?? new Date();

  await prisma.retentionAccessLog.create({
    data: {
      targetType: input.targetType,
      retainedIdentityId: input.retainedIdentityId ?? undefined,
      retainedVaultObjectId: input.retainedVaultObjectId ?? undefined,
      vaultTarget: input.vaultTarget ?? undefined,
      accessedBy: input.accessedBy,
      accessReason: input.accessReason,
      approvalReference: input.approvalReference,
      purpose: input.purpose,
      result: input.result,
      disclosedFields: input.disclosedFields,
      logRetentionHoldUntil: new Date(
        createdAt.getTime() + RETENTION_ACCESS_LOG_RETENTION_DAYS * RETENTION_DAY_MS,
      ),
      createdAt,
    },
  });
}
