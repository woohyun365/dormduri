import type { Prisma } from '@repo/database/client';
import { hasMessageEnforcementRecordSinceTx } from '../../chat/retention/message-enforcement-record.query.js';
import { resolveEnforcementRecordWindowStart } from '../../retention/retained-identities/retained-identity-decision.policy.js';
import { hasParticipantEnforcementRecordSinceTx } from '../../season-participants/retention/participant-enforcement-record.query.js';
import { hasOpenReportAgainstUserTx } from '../../social-safety/reports/retention/open-report-target.query.js';
import { hasOpenAppealTx } from '../../support/queries/open-appeal.query.js';
import { hasNicknameEnforcementRecordSinceTx } from '../identity/retention/nickname-enforcement-record.query.js';

export interface AccountDeletionHoldSources {
  disputeOpen: boolean;
  reportOpen: boolean;
  enforcementRecord: boolean;
}

// Reads every retention decision input that has a source before deletion (data-retention.md DR-R7)
// in the deletion transaction, before the snapshot that the decision shapes.
export async function findAccountDeletionHoldSourcesTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; deletedAt: Date },
): Promise<AccountDeletionHoldSources> {
  const since = resolveEnforcementRecordWindowStart(input.deletedAt);
  const disputeOpen = await hasOpenAppealTx(tx, input.userId);
  const reportOpen = await hasOpenReportAgainstUserTx(tx, input.userId);
  const enforcementRecord =
    (await hasParticipantEnforcementRecordSinceTx(tx, { userId: input.userId, since })) ||
    (await hasNicknameEnforcementRecordSinceTx(tx, { userId: input.userId, since })) ||
    (await hasMessageEnforcementRecordSinceTx(tx, { userId: input.userId, since }));

  return { disputeOpen, reportOpen, enforcementRecord };
}
