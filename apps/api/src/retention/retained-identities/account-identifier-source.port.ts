import { Injectable } from '@nestjs/common';
import type { Prisma } from '@repo/database/client';
import { RequiredPort } from '../../platform/composition/required-port.js';

export interface RetainedAccountIdentifiers {
  id: string;
  email: string;
  emailNormalized: string;
  deletedAt: Date | null;
}

/** The account identifiers that the retained identity snapshot seals. The user context owns the account row and reads it. */
export interface AccountIdentifierSourcePort {
  /** Reads with the client of the transaction that writes the snapshot. */
  findAccountIdentifiers(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<RetainedAccountIdentifiers | null>;
}

@Injectable()
export class AccountIdentifierSourceRegistry
  extends RequiredPort<AccountIdentifierSourcePort>
  implements AccountIdentifierSourcePort
{
  findAccountIdentifiers(
    ...args: Parameters<AccountIdentifierSourcePort['findAccountIdentifiers']>
  ) {
    return this.implementation.findAccountIdentifiers(...args);
  }
}
