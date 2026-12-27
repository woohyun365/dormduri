import { carriedMeasuresSince } from '#compliance/retention/account-carryovers/account-carryover.repository.js';
import type { AccountCarryoverSource } from '#user/account-lifecycle/ports/account-carryover-source.port.js';
import {
  carryBlocksTx,
  isBlockedByCurrentMemberTx,
} from '../blocks/repositories/carried-block.repository.js';
import { hasCountedMeasureTx } from '../enforcements/retention/counted-measure.query.js';

/**
 * The measures stay with the withdrawn account, where the backoffice reads them through the link, so only the blocks are
 * written for the new account.
 */
export const safetyAccountCarryoverSource: AccountCarryoverSource = {
  async hasRecordTx(tx, { userId, at }) {
    return (
      (await hasCountedMeasureTx(tx, { userId, since: carriedMeasuresSince(at) })) ||
      (await isBlockedByCurrentMemberTx(tx, userId))
    );
  },
  carryTx: carryBlocksTx,
};
