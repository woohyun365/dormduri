import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import {
  createAccountCarryoverTx,
  linkAccountCarryoversTx,
} from '#compliance/retention/account-carryovers/account-carryover.repository.js';
import {
  SafetyCarryoverSourceRegistry,
  SeasonCarryoverSourceRegistry,
} from '../ports/account-carryover-source.port.js';

/** Links a withdrawn account to the account that signs up with the same email again (incident-enforcement.md IE-R10). */
@Injectable()
export class AccountRejoinService {
  constructor(
    private readonly safety: SafetyCarryoverSourceRegistry,
    private readonly season: SeasonCarryoverSourceRegistry,
  ) {}

  /** In the withdrawal transaction: leaves the link only when there is something to carry. */
  async leaveCarryoverTx(
    tx: Prisma.TransactionClient,
    input: { userId: string; email: string; withdrawnAt: Date; reportOpen: boolean },
  ): Promise<void> {
    const record = { userId: input.userId, at: input.withdrawnAt };
    if (
      input.reportOpen ||
      (await this.safety.hasRecordTx(tx, record)) ||
      (await this.season.hasRecordTx(tx, record))
    ) {
      await createAccountCarryoverTx(tx, {
        withdrawnUserId: input.userId,
        email: input.email,
        withdrawnAt: input.withdrawnAt,
      });
    }
  }

  /** In the sign-up transaction, after the account row: the same statements whether or not anything is carried. */
  async carryOverTx(
    tx: Prisma.TransactionClient,
    input: { userId: string; email: string; now: Date },
  ): Promise<void> {
    const { userId, now } = input;
    const withdrawnUserIds = await linkAccountCarryoversTx(tx, input);
    await this.safety.carryTx(tx, { withdrawnUserIds, userId, now });
    await this.season.carryTx(tx, { withdrawnUserIds, userId, now });
  }
}
