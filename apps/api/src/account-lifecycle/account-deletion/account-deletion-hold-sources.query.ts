import type { FactoryProvider } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { resolveEnforcementRecordWindowStart } from '#compliance/retention/retained-identities/retained-identity-decision.policy.js';
import {
  ACCOUNT_DELETION_HOLD_SOURCES,
  type AccountDeletionHoldReason,
  type AccountDeletionHoldSource,
  type AccountDeletionHoldSourceInput,
} from '../ports/account-deletion-hold-source.port.js';

export type AccountDeletionHoldSources = Record<AccountDeletionHoldReason, boolean>;

type HoldSource = AccountDeletionHoldSource & { readonly reason: AccountDeletionHoldReason };

/**
 * Reads every retention decision input that has a source before deletion (data-retention.md DR-R7). The withdrawal reads
 * it in the deletion transaction, before the snapshot that the decision shapes, and the release of a hold reads it again.
 */
export class AccountDeletionHoldSourcesQuery {
  constructor(private readonly sources: readonly HoldSource[]) {}

  async findHoldSourcesTx(
    tx: Prisma.TransactionClient,
    input: { userId: string; deletedAt: Date },
  ): Promise<AccountDeletionHoldSources> {
    const holdInput = {
      userId: input.userId,
      since: resolveEnforcementRecordWindowStart(input.deletedAt),
      deletedAt: input.deletedAt,
    };
    const disputeOpen = await this.hasAnyTx(tx, 'disputeOpen', holdInput);
    const reportOpen = await this.hasAnyTx(tx, 'reportOpen', holdInput);
    const enforcementRecord = await this.hasAnyTx(tx, 'enforcementRecord', holdInput);

    return { disputeOpen, reportOpen, enforcementRecord };
  }

  // Sources are read in the listed order and each reason stops at its first record.
  private async hasAnyTx(
    tx: Prisma.TransactionClient,
    reason: AccountDeletionHoldReason,
    input: AccountDeletionHoldSourceInput,
  ): Promise<boolean> {
    for (const source of this.sources) {
      if (source.reason === reason && (await source.hasHoldRecordTx(tx, input))) {
        return true;
      }
    }
    return false;
  }
}

export const ACCOUNT_DELETION_HOLD_SOURCES_QUERY_PROVIDER: FactoryProvider<AccountDeletionHoldSourcesQuery> =
  {
    provide: AccountDeletionHoldSourcesQuery,
    useFactory: (...sources: HoldSource[]) => new AccountDeletionHoldSourcesQuery(sources),
    inject: [...ACCOUNT_DELETION_HOLD_SOURCES],
  };
