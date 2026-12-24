import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '../../platform/composition/required-port.js';
import type { RegistrationBlock } from '../../retention/registration-blocks/registration-block.repository.js';

export interface AccountDeletionHoldSourceInput {
  userId: string;
  // Start of the enforcement record window (deletion time minus the retention decision window).
  since: Date;
  deletedAt: Date;
}

// Account deletion hold source (data-retention.md DR-R7): the owner of a record answers, inside the deletion
// transaction, whether one of its records holds the deleting user's identity.
export interface AccountDeletionHoldSource {
  hasHoldRecordTx(
    tx: Prisma.TransactionClient,
    input: AccountDeletionHoldSourceInput,
  ): Promise<boolean>;
}

/** The input of the retention decision that a record of a source turns on. */
export type AccountDeletionHoldReason = 'disputeOpen' | 'reportOpen' | 'enforcementRecord';

export abstract class AccountDeletionHoldSourceRegistry
  extends RequiredPort<AccountDeletionHoldSource>
  implements AccountDeletionHoldSource
{
  abstract readonly reason: AccountDeletionHoldReason;

  hasHoldRecordTx(tx: Prisma.TransactionClient, input: AccountDeletionHoldSourceInput) {
    return this.implementation.hasHoldRecordTx(tx, input);
  }
}

@Injectable()
export class OpenAppealHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'disputeOpen';
}

@Injectable()
export class OpenReportHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'reportOpen';
}

@Injectable()
export class ParticipantEnforcementHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'enforcementRecord';
}

@Injectable()
export class NicknameEnforcementHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'enforcementRecord';
}

@Injectable()
export class MessageEnforcementHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'enforcementRecord';
}

@Injectable()
export class LedgerEnforcementHoldSourceRegistry extends AccountDeletionHoldSourceRegistry {
  readonly reason = 'enforcementRecord';
}

/**
 * Every source the deletion must read, in reading order. AccountDeletionPortsModule provides exactly these and
 * AccountDeletionHoldSourcesQuery reads exactly these, so a source left out here cannot be registered, and one listed
 * here without an implementation stops the start. A missing source would delete records that must stay, and would
 * release holds already placed.
 */
export const ACCOUNT_DELETION_HOLD_SOURCES = [
  OpenAppealHoldSourceRegistry,
  OpenReportHoldSourceRegistry,
  ParticipantEnforcementHoldSourceRegistry,
  NicknameEnforcementHoldSourceRegistry,
  MessageEnforcementHoldSourceRegistry,
  LedgerEnforcementHoldSourceRegistry,
] as const;

// Registration block source (incident-enforcement.md IE-R5): the owner of reports and sanctions answers, inside the
// deletion transaction, whether the deleting user's email may open a new account and, if not, until when.
export interface AccountDeletionRegistrationBlockSource {
  findBlockTx(
    tx: Prisma.TransactionClient,
    input: {
      userId: string;
      deletedAt: Date;
      // The hold sources already read this: an open report names the deleting user as its target.
      reportOpen: boolean;
    },
  ): Promise<RegistrationBlock | null>;
}

@Injectable()
export class RegistrationBlockSourceRegistry
  extends RequiredPort<AccountDeletionRegistrationBlockSource>
  implements AccountDeletionRegistrationBlockSource
{
  findBlockTx(...args: Parameters<AccountDeletionRegistrationBlockSource['findBlockTx']>) {
    return this.implementation.findBlockTx(...args);
  }
}
