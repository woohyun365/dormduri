import type { Prisma } from '@repo/database/client';
import { messageEnforcementDeletionHoldSource } from '../../chat/retention/message-enforcement-record.query.js';
import { hasNicknameEnforcementRecordSinceTx } from '../../profiles/identity/retention/nickname-enforcement-record.query.js';
import { resolveEnforcementRecordWindowStart } from '../../retention/retained-identities/retained-identity-decision.policy.js';
import { participantEnforcementDeletionHoldSource } from '../../season-participants/retention/participant-enforcement-record.query.js';
import {
  ledgerEnforcementDeletionHoldSource,
  openReportDeletionHoldSource,
  safetyRegistrationBlockSource,
} from '../../social-safety/account-deletion-hold-sources.js';
import { openAppealDeletionHoldSource } from '../../support/queries/open-appeal.query.js';
import type {
  AccountDeletionHoldSource,
  AccountDeletionHoldSourceInput,
} from '../ports/account-deletion-hold-source.port.js';

export interface AccountDeletionHoldSources {
  disputeOpen: boolean;
  reportOpen: boolean;
  enforcementRecord: boolean;
}

// Hold sources outside the account modules implement the account-lifecycle port. The profiles source
// (policy-enforced nickname change) is read through the profiles public read query, below this module.
const disputeHoldSources: readonly AccountDeletionHoldSource[] = [openAppealDeletionHoldSource];
const reportHoldSources: readonly AccountDeletionHoldSource[] = [openReportDeletionHoldSource];
const profilesNicknameEnforcementHoldSource: AccountDeletionHoldSource = {
  hasHoldRecordTx: (tx, input) => hasNicknameEnforcementRecordSinceTx(tx, input),
};
const enforcementHoldSources: readonly AccountDeletionHoldSource[] = [
  participantEnforcementDeletionHoldSource,
  profilesNicknameEnforcementHoldSource,
  messageEnforcementDeletionHoldSource,
  ledgerEnforcementDeletionHoldSource,
];

// Reads every retention decision input that has a source before deletion (data-retention.md DR-R7)
// in the deletion transaction, before the snapshot that the decision shapes. Sources are read in the
// listed order and each group stops at its first record.
export async function findAccountDeletionHoldSourcesTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; deletedAt: Date },
): Promise<AccountDeletionHoldSources> {
  const holdInput = {
    userId: input.userId,
    since: resolveEnforcementRecordWindowStart(input.deletedAt),
    deletedAt: input.deletedAt,
  };
  const disputeOpen = await hasAnyHoldRecordTx(tx, disputeHoldSources, holdInput);
  const reportOpen = await hasAnyHoldRecordTx(tx, reportHoldSources, holdInput);
  const enforcementRecord = await hasAnyHoldRecordTx(tx, enforcementHoldSources, holdInput);

  return { disputeOpen, reportOpen, enforcementRecord };
}

// Whether the withdrawing email may open a new account, read after the hold sources in the same transaction.
export function findRegistrationBlockTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; deletedAt: Date; reportOpen: boolean },
) {
  return safetyRegistrationBlockSource.findBlockTx(tx, input);
}

async function hasAnyHoldRecordTx(
  tx: Prisma.TransactionClient,
  sources: readonly AccountDeletionHoldSource[],
  input: AccountDeletionHoldSourceInput,
): Promise<boolean> {
  for (const source of sources) {
    if (await source.hasHoldRecordTx(tx, input)) {
      return true;
    }
  }
  return false;
}
