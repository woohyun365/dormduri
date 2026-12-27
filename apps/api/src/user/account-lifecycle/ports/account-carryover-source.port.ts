import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '#platform/composition/required-port.js';

/**
 * What a withdrawn account leaves for the account that signs up with the same email again (incident-enforcement.md
 * IE-R10). The owner of the records answers both questions in the caller's transaction.
 */
export interface AccountCarryoverSource {
  /** Whether the member withdrawing at `at` leaves something to carry. disposeEndedAccountCarryovers.sql repeats the rule. */
  hasRecordTx(tx: Prisma.TransactionClient, input: { userId: string; at: Date }): Promise<boolean>;
  /**
   * Gives the new account what the withdrawn accounts left. Runs the same statements when there is nothing to carry, so a
   * sign-up does not show whether the email had an account.
   */
  carryTx(
    tx: Prisma.TransactionClient,
    input: { withdrawnUserIds: readonly string[]; userId: string; now: Date },
  ): Promise<void>;
}

abstract class AccountCarryoverSourceRegistry
  extends RequiredPort<AccountCarryoverSource>
  implements AccountCarryoverSource
{
  hasRecordTx(...args: Parameters<AccountCarryoverSource['hasRecordTx']>) {
    return this.implementation.hasRecordTx(...args);
  }

  carryTx(...args: Parameters<AccountCarryoverSource['carryTx']>) {
    return this.implementation.carryTx(...args);
  }
}

/** The measures against the member and the blocks other members hold against them. */
@Injectable()
export class SafetyCarryoverSourceRegistry extends AccountCarryoverSourceRegistry {}

/** The season withdrawals of the member. */
@Injectable()
export class SeasonCarryoverSourceRegistry extends AccountCarryoverSourceRegistry {}
