import type {
  AccountDeletionRequestAccepted,
  RequestAccountDeletion,
} from '@repo/account-contract';
import type { AuthAddressRecordEraser } from '../../auth/application/auth-address-record-eraser.service.js';
import type { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import type { AuthPasswordVerifier } from '../../auth/application/auth-password-verifier.service.js';
import type {
  PrismaService,
  RetentionWorkerPrismaService,
} from '#platform/database/prisma.service.js';
import { createDeletionArchiveJobsTx } from '#compliance/retention/archive-jobs/create-deletion-archive-jobs.command.js';
import { createRegistrationBlockTx } from '#compliance/retention/registration-blocks/registration-block.repository.js';
import type { AccountIdentifierSourcePort } from '#compliance/retention/retained-identities/account-identifier-source.port.js';
import { createRetainedIdentitySnapshotTx } from '#compliance/retention/retained-identities/create-retained-identity-snapshot.command.js';
import { recordDisplayIdentityNicknameChangeAuditTx } from '../../profiles/identity/audit/display-identity-nickname-audit.repository.js';
import type { AccountDeletionRegistrationBlockSource } from '../ports/account-deletion-hold-source.port.js';
import type { AccountDeletionSeasonPort } from '../ports/account-deletion-season.port.js';
import type { SignupSourceErasePort } from '../ports/signup-source.port.js';
import type { AccountRejoinService } from '../rejoin/account-rejoin.service.js';
import type { AccountDeletionHoldSourcesQuery } from './account-deletion-hold-sources.query.js';
import {
  buildAccountDeletionRetainedIdentityMetadata,
  buildDeletedDisplayIdentityNormalized,
} from './account-deletion-deidentification.mapper.js';
import {
  applyDisplayIdentityDeletionTombstoneTx,
  deleteAcademicIdentityForDeletedUserTx,
  deleteProfileBasicsNoticesAndReviewItemsForDeletedUserTx,
  findAccountDeletionTransactionUser,
  findAccountDeletionUser,
  markAccountDeletedTx,
  minimizeSeasonParticipantProfilesForDeletedUserTx,
  revokeActiveAuthSessionsForDeletedUserTx,
  supersedePendingLegalRevisionNoticeMailsForDeletedUserTx,
} from './account-deletion.repository.js';
import {
  assertAccountDeletionAllowedForCurrentSeasonParticipant,
  assertAccountDeletionPasswordMatches,
  assertAccountDeletionUserExists,
  assertAccountIsNotDeleted,
} from './account-deletion-precondition.policy.js';
import {
  appendAccountChangeEvent,
  type AccountChangeEventInput,
} from '../../accounts/events/account-change-event.writer.js';
import type { Prisma } from '@repo/database/client';
import type { AccountDeletionTransactionUser } from './account-deletion.repository.js';

interface RequestAccountDeletionCommandDeps {
  prisma: PrismaService;
  retentionWorkerPrisma: RetentionWorkerPrismaService;
  season: AccountDeletionSeasonPort;
  passwordVerifier: Pick<AuthPasswordVerifier, 'verifyAccountPassword'>;
  addressRecordEraser: Pick<
    AuthAddressRecordEraser,
    'eraseInTransaction' | 'eraseRecoveryEmailInTransaction'
  >;
  sessionEndSignal: Pick<AccountSessionEndSignal, 'send'>;
  accountIdentifiers: AccountIdentifierSourcePort;
  holdSources: Pick<AccountDeletionHoldSourcesQuery, 'findHoldSourcesTx'>;
  registrationBlockSource: AccountDeletionRegistrationBlockSource;
  rejoin: Pick<AccountRejoinService, 'leaveCarryoverTx'>;
  signupSource: SignupSourceErasePort;
}

/**
 * What a replayed withdrawal did. A replay runs after a backup restore, for an account that withdrew after the
 * restore point (data-retention.md DR-R14): one that is gone or already withdrawn in the restored copy is skipped,
 * and one that the restored copy shows registered in the current season is left as it is and counted.
 */
export type AccountDeletionReplayOutcome =
  'deleted' | 'already-deleted' | 'not-found' | 'season-blocked';

interface AccountDeletionActor {
  event: Pick<
    AccountChangeEventInput,
    'actorType' | 'actorUserId' | 'operatorAuditEventId' | 'reason'
  >;
  auditActorId: string;
}

function memberDeletionActor(userId: string): AccountDeletionActor {
  return {
    event: { actorType: 'USER', actorUserId: userId, reason: null },
    auditActorId: 'account-deletion',
  };
}

// An operator replays the withdrawal: no member password is checked, so the change is recorded with a system actor.
const RESTORE_REPLAY_DELETION_ACTOR: AccountDeletionActor = {
  event: { actorType: 'SYSTEM', actorUserId: null, reason: 'RESTORE_REPLAY' },
  auditActorId: 'account-deletion-restore-replay',
};

// An operator withdraws a restricted account. Who did it and why stays on the admin audit row this id names.
function operatorDeletionActor(operatorAuditEventId: string): AccountDeletionActor {
  return {
    event: { actorType: 'ADMIN', actorUserId: null, operatorAuditEventId, reason: null },
    auditActorId: 'account-deletion-operator',
  };
}

export function createRequestAccountDeletionCommand(deps: RequestAccountDeletionCommandDeps) {
  return {
    async requestAccountDeletion(
      userId: string,
      input: RequestAccountDeletion,
    ): Promise<AccountDeletionRequestAccepted> {
      const now = await deps.prisma.getDatabaseNow();
      const user = await findAccountDeletionUser(deps.prisma, userId);

      assertAccountDeletionUserExists(user);
      assertAccountIsNotDeleted(user);
      if (user.passwordHash === null) {
        throw new Error('[UserDeletionOwner] user password credential row is required');
      }
      if (user.campus === null) {
        throw new Error('[UserDeletionOwner] user profile basics row is required');
      }

      const passwordMatches = await deps.passwordVerifier.verifyAccountPassword(
        user.passwordHash,
        input.password,
      );
      assertAccountDeletionPasswordMatches(passwordMatches);

      const season = await deps.season.findCurrentSeason(user.campus, now);
      if (season) {
        assertAccountDeletionAllowedForCurrentSeasonParticipant(
          await deps.season.findParticipation(deps.prisma, {
            seasonId: season.id,
            userId: user.id,
          }),
          season,
        );
      }

      await deps.retentionWorkerPrisma.runSerializableTransaction(async (tx) => {
        const txUser = await findAccountDeletionTransactionUser(tx, user.id);

        assertAccountDeletionUserExists(txUser);
        assertAccountIsNotDeleted(txUser);

        if (season) {
          assertAccountDeletionAllowedForCurrentSeasonParticipant(
            await deps.season.findParticipation(tx, { seasonId: season.id, userId: txUser.id }),
            season,
          );
        }

        await applyAccountDeletionTx(tx, deps, {
          txUser,
          now,
          actor: memberDeletionActor(txUser.id),
        });
      });

      return {
        state: 'DEIDENTIFIED_RETAINED',
        deletedAt: now.toISOString(),
      };
    },

    /**
     * Withdraws the account again with its original withdrawal time, so every hold and deadline counts from the
     * moment the member withdrew. The member's password is not checked (an operator runs the replay); the season
     * participation and withdrawn checks are the same as for a member's own request, read at the original time.
     */
    async replayAccountDeletion(
      userId: string,
      input: { deletedAt: Date },
    ): Promise<AccountDeletionReplayOutcome> {
      const databaseNow = await deps.prisma.getDatabaseNow();
      if (
        Number.isNaN(input.deletedAt.getTime()) ||
        input.deletedAt.getTime() > databaseNow.getTime()
      ) {
        throw new Error('[UserDeletionOwner] a replayed withdrawal time must not be in the future');
      }
      const now = input.deletedAt;
      const user = await findAccountDeletionUser(deps.prisma, userId);
      if (!user) {
        return 'not-found';
      }
      if (user.deletedAt) {
        return 'already-deleted';
      }
      if (user.campus === null) {
        throw new Error('[UserDeletionOwner] user profile basics row is required');
      }

      const season = await deps.season.findCurrentSeason(user.campus, now);
      if (season) {
        const participation = await deps.season.findParticipation(deps.prisma, {
          seasonId: season.id,
          userId: user.id,
        });
        if (participation?.registered) {
          return 'season-blocked';
        }
      }

      return deps.retentionWorkerPrisma.runSerializableTransaction(async (tx) => {
        const txUser = await findAccountDeletionTransactionUser(tx, user.id);
        if (!txUser) {
          return 'not-found';
        }
        if (txUser.deletedAt) {
          return 'already-deleted';
        }
        if (season) {
          const participation = await deps.season.findParticipation(tx, {
            seasonId: season.id,
            userId: txUser.id,
          });
          if (participation?.registered) {
            return 'season-blocked';
          }
        }

        await applyAccountDeletionTx(tx, deps, {
          txUser,
          now,
          actor: RESTORE_REPLAY_DELETION_ACTOR,
        });
        return 'deleted';
      });
    },

    /**
     * Withdraws the account of a restricted member that an operator asked for (incident-enforcement.md IE-R8), in the
     * caller's retention_worker transaction after its checks. What is kept and blocked is the same as for a member's own
     * request.
     */
    async withdrawByOperatorTx(
      tx: Prisma.TransactionClient,
      input: { userId: string; withdrawnAt: Date; operatorAuditEventId: string },
    ): Promise<void> {
      const txUser = await findAccountDeletionTransactionUser(tx, input.userId);
      assertAccountDeletionUserExists(txUser);
      assertAccountIsNotDeleted(txUser);
      await applyAccountDeletionTx(tx, deps, {
        txUser,
        now: input.withdrawnAt,
        actor: operatorDeletionActor(input.operatorAuditEventId),
      });
    },
  };
}

// The withdrawal itself, in the caller's retention_worker transaction after the caller's checks: one commit
// de-identifies the account, places its holds, registration block, rejoin link and archive jobs, ends its sessions and
// records the change.
async function applyAccountDeletionTx(
  tx: Prisma.TransactionClient,
  deps: Pick<
    RequestAccountDeletionCommandDeps,
    | 'addressRecordEraser'
    | 'sessionEndSignal'
    | 'accountIdentifiers'
    | 'holdSources'
    | 'registrationBlockSource'
    | 'rejoin'
    | 'signupSource'
  >,
  input: { txUser: AccountDeletionTransactionUser; now: Date; actor: AccountDeletionActor },
) {
  const { txUser, now, actor } = input;
  if (!txUser.displayIdentity) {
    throw new Error('[UserDeletionOwner] user display identity row is required');
  }

  const holdSources = await deps.holdSources.findHoldSourcesTx(tx, {
    userId: txUser.id,
    deletedAt: now,
  });
  const retained = await createRetainedIdentitySnapshotTx(tx, deps.accountIdentifiers, {
    userId: txUser.id,
    deletedAt: now,
    ...holdSources,
    // No path records a legal hold before deletion (data-retention.md DR-R7).
    legalHoldReason: null,
    manualRetentionUntil: null,
    metadata: buildAccountDeletionRetainedIdentityMetadata(),
  });

  const registrationBlock = await deps.registrationBlockSource.findBlockTx(tx, {
    userId: txUser.id,
    deletedAt: now,
    reportOpen: holdSources.reportOpen,
  });
  if (registrationBlock) {
    await createRegistrationBlockTx(tx, {
      withdrawnUserId: txUser.id,
      email: txUser.emailNormalized,
      block: registrationBlock,
    });
  }
  await deps.rejoin.leaveCarryoverTx(tx, {
    userId: txUser.id,
    email: txUser.emailNormalized,
    withdrawnAt: now,
    reportOpen: holdSources.reportOpen,
  });

  const authSubjectKey = await deps.addressRecordEraser.eraseInTransaction(
    tx,
    txUser.emailNormalized,
  );
  // The optional recovery email and the codes kept under it go in the same commit (data-retention.md DR-R25).
  await deps.addressRecordEraser.eraseRecoveryEmailInTransaction(tx, txUser.id);
  await createDeletionArchiveJobsTx(tx, {
    retainedIdentityId: retained.id,
    userId: txUser.id,
    deletedAt: now,
    authSubjectKey,
  });

  await revokeActiveAuthSessionsForDeletedUserTx(tx, deps.sessionEndSignal, {
    userId: txUser.id,
    revokedAt: now,
  });
  await supersedePendingLegalRevisionNoticeMailsForDeletedUserTx(tx, {
    userId: txUser.id,
    supersededAt: now,
  });

  await recordDisplayIdentityNicknameChangeAuditTx(tx, {
    userId: txUser.id,
    retainedIdentityId: retained.id,
    source: 'ACCOUNT_DELETION_DEIDENTIFICATION',
    reason: 'ACCOUNT_DELETION',
    actorType: 'SYSTEM',
    actorId: actor.auditActorId,
    previousNickname: txUser.displayIdentity.nickname,
    previousNicknameNormalized: txUser.displayIdentity.nicknameNormalized,
    nextNickname: retained.displayLabel,
    nextNicknameNormalized: buildDeletedDisplayIdentityNormalized(retained),
    changedAt: now,
  });

  await applyDisplayIdentityDeletionTombstoneTx(tx, {
    userId: txUser.id,
    retained,
    changedAt: now,
  });
  await deleteAcademicIdentityForDeletedUserTx(tx, txUser.id);
  await deleteProfileBasicsNoticesAndReviewItemsForDeletedUserTx(tx, txUser.id);
  await deps.signupSource.eraseTx(tx, txUser.id);
  await minimizeSeasonParticipantProfilesForDeletedUserTx(tx, {
    userId: txUser.id,
    retained,
  });
  await markAccountDeletedTx(tx, {
    userId: txUser.id,
    retained,
    deletedAt: now,
  });
  await appendAccountChangeEvent(tx, {
    userId: txUser.id,
    type: 'DELETION_REQUESTED',
    ...actor.event,
  });
}
