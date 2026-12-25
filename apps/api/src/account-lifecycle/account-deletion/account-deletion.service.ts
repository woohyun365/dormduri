import { Injectable } from '@nestjs/common';
import type {
  AccountDeletionRequestAccepted,
  RequestAccountDeletion,
} from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { AuthAddressRecordEraser } from '../../auth/application/auth-address-record-eraser.service.js';
import { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import { AuthPasswordVerifier } from '../../auth/application/auth-password-verifier.service.js';
import {
  PrismaService,
  RetentionWorkerPrismaService,
} from '../../platform/database/prisma.service.js';
import { AccountIdentifierSourceRegistry } from '../../retention/retained-identities/account-identifier-source.port.js';
import { RegistrationBlockSourceRegistry } from '../ports/account-deletion-hold-source.port.js';
import { AccountDeletionSeasonRegistry } from '../ports/account-deletion-season.port.js';
import { AccountDeletionHoldSourcesQuery } from './account-deletion-hold-sources.query.js';
import {
  createRequestAccountDeletionCommand,
  type AccountDeletionReplayOutcome,
} from './request-account-deletion.command.js';

@Injectable()
export class AccountDeletionService {
  private readonly deletionOwner;

  constructor(
    prisma: PrismaService,
    retentionWorkerPrisma: RetentionWorkerPrismaService,
    season: AccountDeletionSeasonRegistry,
    passwordVerifier: AuthPasswordVerifier,
    addressRecordEraser: AuthAddressRecordEraser,
    sessionEndSignal: AccountSessionEndSignal,
    accountIdentifiers: AccountIdentifierSourceRegistry,
    holdSources: AccountDeletionHoldSourcesQuery,
    registrationBlockSource: RegistrationBlockSourceRegistry,
  ) {
    this.deletionOwner = createRequestAccountDeletionCommand({
      prisma,
      retentionWorkerPrisma,
      season,
      passwordVerifier,
      addressRecordEraser,
      sessionEndSignal,
      accountIdentifiers,
      holdSources,
      registrationBlockSource,
    });
  }

  async requestAccountDeletion(
    authUser: AuthenticatedUserContext,
    input: RequestAccountDeletion,
  ): Promise<AccountDeletionRequestAccepted> {
    return this.deletionOwner.requestAccountDeletion(authUser.id, input);
  }

  // The restore replay one-off (no HTTP route) withdraws an account again after a backup restore.
  replayAccountDeletion(
    userId: string,
    input: { deletedAt: Date },
  ): Promise<AccountDeletionReplayOutcome> {
    return this.deletionOwner.replayAccountDeletion(userId, input);
  }

  /** For the request an operator left (account-deletion-request.task.ts), in its transaction. */
  withdrawByOperatorTx(
    tx: Prisma.TransactionClient,
    input: { userId: string; withdrawnAt: Date; operatorAuditEventId: string },
  ): Promise<void> {
    return this.deletionOwner.withdrawByOperatorTx(tx, input);
  }
}
