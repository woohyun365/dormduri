import type { Prisma } from '@repo/database/client';
import {
  findWithdrawnMemberAnchorTx,
  releaseWithdrawnMemberReportHoldsTx,
} from '#compliance/retention/requests/release-withdrawn-member-report-holds.command.js';
import type { RetentionRequestTask } from '#compliance/retention/requests/retention-request-task.js';

/** Reads what the withdrawal itself read to keep the member's records, again as of now (data-retention.md DR-R7). */
export type FindHoldSourcesTx = (
  tx: Prisma.TransactionClient,
  input: { userId: string; deletedAt: Date },
) => Promise<{ disputeOpen: boolean; reportOpen: boolean; enforcementRecord: boolean }>;

/**
 * Handles the release requests of closed reports and of measures an operator took back. The records stay held while any
 * reason to keep them is left, and then every hold those records gave the member goes together. The assembly root hands the source reader over: the
 * withdrawal owns the list of sources, and other modules answer some of them.
 */
export function createSafetyHoldReleaseRequestTask(
  findHoldSourcesTx: FindHoldSourcesTx,
): RetentionRequestTask {
  return {
    name: 'safety-hold-release-request',

    async listWaiting({ tx, limit }) {
      // A member whose hold is still to be placed waits: releasing first would leave the later hold without a release.
      const placing = await tx.safetyRetentionRequest.findMany({
        where: { kind: 'HOLD_PLACE' },
        distinct: ['targetUserId'],
        select: { targetUserId: true },
      });
      const requests = await tx.safetyRetentionRequest.findMany({
        where: {
          kind: 'HOLD_RELEASE',
          targetUserId: { notIn: placing.map((request) => request.targetUserId) },
        },
        orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: { id: true },
      });
      return requests.map((request) => request.id);
    },

    async handle({ tx, now, id }) {
      const request = await tx.safetyRetentionRequest.findUnique({
        where: { id },
        select: { targetUserId: true },
      });
      if (!request) {
        return;
      }
      const userId = request.targetUserId;
      const anchor = await findWithdrawnMemberAnchorTx(tx, userId);
      if (anchor) {
        const sources = await findHoldSourcesTx(tx, { userId, deletedAt: anchor.deletedAt });
        if (!sources.disputeOpen && !sources.reportOpen && !sources.enforcementRecord) {
          await releaseWithdrawnMemberReportHoldsTx(tx, { anchor, now });
        }
      }
      await tx.safetyRetentionRequest.deleteMany({ where: { id } });
    },
  };
}
