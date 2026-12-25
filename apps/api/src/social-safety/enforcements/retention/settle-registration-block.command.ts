import type { Prisma } from '@repo/database/client';
import { findMemberWithdrawnAt } from '../../../members/context/member-context.reader.js';
import { settleRegistrationBlockTx } from '../../../retention/registration-blocks/registration-block.repository.js';
import { hasOpenReportReceivedBeforeTx } from '../../reports/retention/open-report-target.query.js';
import {
  mayCreateRegistrationBlock,
  REGISTRATION_BLOCK_EFFECTIVE_AT,
} from '../policies/registration-block.policy.js';
import { safetyRegistrationBlockSource } from './withdrawal-registration-block.query.js';

/**
 * Decides again whether a withdrawn member's email may open a new account, after a report about them closed
 * or a measure against them was lifted
 * (incident-enforcement.md IE-R5): the sanctions in force count whenever they were made, but an open report counts only
 * when it came before the withdrawal, so a report made later never blocks by itself.
 */
export async function settleWithdrawnMemberRegistrationBlockTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; now: Date; effectiveAt?: Date },
): Promise<void> {
  const { userId, now, effectiveAt = REGISTRATION_BLOCK_EFFECTIVE_AT } = input;
  const deletedAt = await findMemberWithdrawnAt(tx, userId);
  if (!deletedAt) {
    return;
  }
  const block = await safetyRegistrationBlockSource.findBlockTx(tx, {
    userId,
    deletedAt,
    reportOpen: await hasOpenReportReceivedBeforeTx(tx, { userId, before: deletedAt }),
  });
  await settleRegistrationBlockTx(tx, {
    withdrawnUserId: userId,
    block: block && block.blockedUntil.getTime() > now.getTime() ? block : null,
    mayCreate: mayCreateRegistrationBlock({ deletedAt, effectiveAt }),
  });
}
