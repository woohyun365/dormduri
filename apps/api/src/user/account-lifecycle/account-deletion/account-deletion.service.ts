import { Injectable, Logger } from '@nestjs/common';
import type {
  AccountDeletionForm,
  AccountDeletionRequestAccepted,
  RequestAccountDeletion,
} from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';
import type { WithdrawalRun } from '@repo/support-data-access';
import { errorType } from '#platform/observability/logging/error-type.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { AuthAddressRecordEraser } from '../../auth/application/auth-address-record-eraser.service.js';
import { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import { AuthPasswordVerifier } from '../../auth/application/auth-password-verifier.service.js';
import { AccountPasswordAdmission } from '../../auth/credentials/account-password-admission.service.js';
import { PrismaService, RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { AccountIdentifierSourceRegistry } from '#compliance/retention/retained-identities/account-identifier-source.port.js';
import { leavesWithdrawalRecords } from '#compliance/retention/account-carryovers/withdrawal-records-effective-at.js';
import { AccountLifecycleMetricsService } from '../observability/account-lifecycle-metrics.service.js';
import { RegistrationBlockSourceRegistry } from '../ports/account-deletion-hold-source.port.js';
import { AccountDeletionReasonRegistry } from '../ports/account-deletion-reason.port.js';
import { AccountDeletionSeasonRegistry } from '../ports/account-deletion-season.port.js';
import { SignupSourceEraseRegistry } from '../ports/signup-source.port.js';
import { AccountRejoinService } from '../rejoin/account-rejoin.service.js';
import { AccountDeletionHoldSourcesQuery } from './account-deletion-hold-sources.query.js';
import {
  createRequestAccountDeletionCommand,
  type AccountDeletionReplayOutcome,
} from './request-account-deletion.command.js';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);
  private readonly deletionOwner;

  constructor(
    private readonly prisma: PrismaService,
    private readonly retentionWorkerPrisma: RetentionWorkerPrismaService,
    season: AccountDeletionSeasonRegistry,
    passwordVerifier: AuthPasswordVerifier,
    addressRecordEraser: AuthAddressRecordEraser,
    sessionEndSignal: AccountSessionEndSignal,
    accountIdentifiers: AccountIdentifierSourceRegistry,
    holdSources: AccountDeletionHoldSourcesQuery,
    registrationBlockSource: RegistrationBlockSourceRegistry,
    rejoin: AccountRejoinService,
    private readonly passwordAdmission: AccountPasswordAdmission,
    signupSource: SignupSourceEraseRegistry,
    private readonly reasons: AccountDeletionReasonRegistry,
    private readonly metrics: AccountLifecycleMetricsService,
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
      rejoin,
      signupSource,
    });
  }

  async requestAccountDeletion(
    authUser: AuthenticatedUserContext,
    input: RequestAccountDeletion,
  ): Promise<AccountDeletionRequestAccepted> {
    await this.passwordAdmission.assertAllowed(authUser.id);
    const accepted = await this.deletionOwner.requestAccountDeletion(authUser.id, input);
    if (leavesWithdrawalRecords(new Date(accepted.deletedAt))) {
      await this.collectReason(input);
    }
    return accepted;
  }

  /** What the withdrawal page asks before it draws its question. */
  async readForm(): Promise<AccountDeletionForm> {
    return { takesNote: await this.reasons.takesNote() };
  }

  // The withdrawal is committed by now, so a count that fails is only reported, without the reason or the member.
  private async collectReason({ reason, note }: RequestAccountDeletion): Promise<void> {
    try {
      await this.reasons.collect({ reason: reason ?? null, note: note || null });
    } catch (error) {
      this.metrics.recordDeletionReasonCountFailure();
      this.logger.error(`withdrawal reason was not counted: ${errorType(error)}`);
    }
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

  /**
   * Where the withdrawal an operator runs stands. The waiting run is read before the account: a run that is done goes in
   * the transaction that withdraws the account, so one of the two reads always meets it.
   */
  async readWithdrawalRun(userId: string): Promise<WithdrawalRun> {
    const waiting = await this.retentionWorkerPrisma.safetyRetentionRequest.findFirst({
      where: { kind: 'ACCOUNT_DELETION', targetUserId: userId, skippedAt: null },
      select: { id: true },
    });
    if (waiting) return 'WAITING';
    const account = await this.prisma.userAccount.findUnique({
      where: { id: userId },
      select: { deletedAt: true },
    });
    return account && account.deletedAt === null ? 'NONE' : 'DONE';
  }
}
