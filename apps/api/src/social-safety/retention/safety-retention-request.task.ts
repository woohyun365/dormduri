import { holdWithdrawnMemberRecordsTx } from '../../retention/requests/hold-withdrawn-member-records.command.js';
import type { RetentionRequestTask } from '../../retention/requests/retention-request-task.js';

/** Handles the requests the safety records left for the retention_worker role. */
export const safetyRetentionRequestTask: RetentionRequestTask = {
  name: 'safety-retention-request',

  async listWaiting({ tx, limit }) {
    const requests = await tx.safetyRetentionRequest.findMany({
      orderBy: [{ requestedAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: { id: true },
    });
    return requests.map((request) => request.id);
  },

  async handle({ tx, id }) {
    const request = await tx.safetyRetentionRequest.findUnique({
      where: { id },
      select: { targetUserId: true, reportCaseId: true },
    });
    if (!request) {
      return;
    }
    await holdWithdrawnMemberRecordsTx(tx, {
      userId: request.targetUserId,
      reportCaseId: request.reportCaseId,
    });
    await tx.safetyRetentionRequest.deleteMany({ where: { id } });
  },
};
