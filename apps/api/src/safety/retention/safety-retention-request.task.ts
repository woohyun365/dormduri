import {
  createAccountCarryoverFromAnchorTx,
  disposeEndedAccountCarryoversTx,
} from '#compliance/retention/account-carryovers/account-carryover.repository.js';
import { holdWithdrawnMemberRecordsTx } from '#compliance/retention/requests/hold-withdrawn-member-records.command.js';
import type { RetentionRequestTask } from '#compliance/retention/requests/retention-request-task.js';
import { settleWithdrawnMemberRegistrationBlockTx } from '../enforcements/retention/settle-registration-block.command.js';

/**
 * Handles the requests the safety records left for the retention_worker role: a hold for a report about a withdrawn
 * member, with the link to the account they may sign up with again, and after a report closed or a measure was lifted the
 * sign-up block to decide again and the link to delete when nothing is left to carry.
 * safety-hold-release-request.task.ts releases holds.
 */
export const safetyRetentionRequestTask: RetentionRequestTask = {
  name: 'safety-retention-request',

  async listWaiting({ tx, limit }) {
    // A kind of a later release waits for that release: an API that went back to this one must not handle or delete it.
    const requests = await tx.safetyRetentionRequest.findMany({
      where: { kind: { in: ['HOLD_PLACE', 'BLOCK_SETTLE'] } },
      orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true },
    });
    return requests.map((request) => request.id);
  },

  async handle({ tx, now, id }) {
    const request = await tx.safetyRetentionRequest.findUnique({
      where: { id },
      select: { kind: true, targetUserId: true, reportCaseId: true },
    });
    if (!request) {
      return;
    }
    const userId = request.targetUserId;
    if (request.kind === 'HOLD_PLACE') {
      // A CHECK of the table: only a report asks for a hold.
      if (request.reportCaseId === null)
        throw new Error('[SafetyRetention] HOLD_PLACE needs a report');
      await holdWithdrawnMemberRecordsTx(tx, { userId, reportCaseId: request.reportCaseId });
      await createAccountCarryoverFromAnchorTx(tx, { withdrawnUserId: userId, now });
    } else {
      await settleWithdrawnMemberRegistrationBlockTx(tx, { userId, now });
      await disposeEndedAccountCarryoversTx(tx, { now, limit: 1, withdrawnUserId: userId });
    }
    await tx.safetyRetentionRequest.deleteMany({ where: { id } });
  },
};
