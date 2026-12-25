import type { Prisma } from '@repo/database/client';
import { SafetyStateError } from './safety-state-error.js';

type RetentionRequestClient = Pick<Prisma.TransactionClient, 'safetyRetentionRequest'>;

/**
 * Asks the user API to settle what is left on a member who has withdrawn when a report closes, or when a measure is
 * revoked or a text restored (no report then): the hold on the retained records (data-retention.md DR-R7) and the limit
 * on signing up again (incident-enforcement.md IE-R5). Its sweep handles both and decides again from what is left. The
 * write returns no row.
 */
export async function requestWithdrawnMemberSettlement(
  tx: RetentionRequestClient,
  input: {
    readonly targetUserId: string;
    readonly reportCaseId: string | null;
    readonly now: Date;
  },
): Promise<void> {
  const { targetUserId, reportCaseId, now } = input;
  await tx.safetyRetentionRequest.createMany({
    data: (['HOLD_RELEASE', 'BLOCK_SETTLE'] as const).map((kind) => ({
      kind,
      targetUserId,
      reportCaseId,
      requestedAt: now,
    })),
  });
}

/**
 * Asks the user API to withdraw a member who cannot sign in because of a measure (incident-enforcement.md IE-R8). A
 * member has one request waiting at a time (a partial unique index); one that was skipped does not count.
 */
export async function requestMemberWithdrawal(
  tx: RetentionRequestClient,
  input: {
    readonly targetUserId: string;
    readonly operatorAuditEventId: string;
    readonly now: Date;
  },
): Promise<void> {
  const { count } = await tx.safetyRetentionRequest.createMany({
    data: {
      kind: 'ACCOUNT_DELETION',
      targetUserId: input.targetUserId,
      operatorAuditEventId: input.operatorAuditEventId,
      requestedAt: input.now,
    },
    skipDuplicates: true,
  });
  if (count !== 1) throw new SafetyStateError('WITHDRAWAL_ALREADY_REQUESTED');
}
