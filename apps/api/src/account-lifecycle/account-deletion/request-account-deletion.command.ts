import type {
  AccountDeletionRequestAccepted,
  RequestAccountDeletion,
} from '@repo/account-contract';
import type { AuthAddressRecordEraser } from '../../auth/application/auth-address-record-eraser.service.js';
import type { AuthPasswordVerifier } from '../../auth/application/auth-password-verifier.service.js';
import type {
  PrismaService,
  RetentionWorkerPrismaService,
} from '../../platform/database/prisma.service.js';
import { createDeletionArchiveJobsTx } from '../../retention/archive-jobs/create-deletion-archive-jobs.command.js';
import { createRetainedIdentitySnapshotTx } from '../../retention/retained-identities/create-retained-identity-snapshot.command.js';
import type { SeasonContextPort } from '../../seasons/ports/season-context.port.js';
import { recordDisplayIdentityNicknameChangeAuditTx } from '../../profiles/identity/audit/display-identity-nickname-audit.repository.js';
import { findAccountDeletionHoldSourcesTx } from './account-deletion-hold-sources.query.js';
import {
  buildAccountDeletionDisplayAuditMetadata,
  buildAccountDeletionRetainedIdentityMetadata,
  buildDeletedDisplayIdentityNormalized,
} from './account-deletion-deidentification.mapper.js';
import {
  applyDisplayIdentityDeletionTombstoneTx,
  deleteAcademicIdentityForDeletedUserTx,
  deleteProfileBasicsAndDismissedNoticesForDeletedUserTx,
  findAccountDeletionCurrentParticipant,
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
import { appendAccountChangeEvent } from '../../accounts/events/account-change-event.writer.js';

interface RequestAccountDeletionCommandDeps {
  prisma: PrismaService;
  retentionWorkerPrisma: RetentionWorkerPrismaService;
  seasonsService: SeasonContextPort;
  passwordVerifier: Pick<AuthPasswordVerifier, 'verifyAccountPassword'>;
  addressRecordEraser: Pick<AuthAddressRecordEraser, 'eraseInTransaction'>;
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

      const seasonContext = await deps.seasonsService.getCurrentSeasonContext(user.campus, now);
      if (seasonContext) {
        const currentParticipant = await findAccountDeletionCurrentParticipant(deps.prisma, {
          seasonId: seasonContext.season.id,
          userId: user.id,
        });

        assertAccountDeletionAllowedForCurrentSeasonParticipant(currentParticipant, seasonContext);
      }

      await deps.retentionWorkerPrisma.runSerializableTransaction(async (tx) => {
        const txUser = await findAccountDeletionTransactionUser(tx, user.id);

        assertAccountDeletionUserExists(txUser);
        assertAccountIsNotDeleted(txUser);

        if (seasonContext) {
          const txParticipant = await findAccountDeletionCurrentParticipant(tx, {
            seasonId: seasonContext.season.id,
            userId: txUser.id,
          });

          assertAccountDeletionAllowedForCurrentSeasonParticipant(txParticipant, seasonContext);
        }

        if (!txUser.displayIdentity) {
          throw new Error('[UserDeletionOwner] user display identity row is required');
        }

        const holdSources = await findAccountDeletionHoldSourcesTx(tx, {
          userId: txUser.id,
          deletedAt: now,
        });
        const retained = await createRetainedIdentitySnapshotTx(tx, {
          userId: txUser.id,
          deletedAt: now,
          ...holdSources,
          // No path records a legal hold before deletion (data-retention.md DR-R7).
          legalHoldReason: null,
          manualRetentionUntil: null,
          metadata: buildAccountDeletionRetainedIdentityMetadata(),
        });

        const authSubjectKey = await deps.addressRecordEraser.eraseInTransaction(
          tx,
          txUser.emailNormalized,
        );
        await createDeletionArchiveJobsTx(tx, {
          retainedIdentityId: retained.id,
          userId: txUser.id,
          deletedAt: now,
          authSubjectKey,
        });

        await revokeActiveAuthSessionsForDeletedUserTx(tx, {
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
          actorId: 'account-deletion',
          previousNickname: txUser.displayIdentity.nickname,
          previousNicknameNormalized: txUser.displayIdentity.nicknameNormalized,
          nextNickname: retained.displayLabel,
          nextNicknameNormalized: buildDeletedDisplayIdentityNormalized(retained),
          changedAt: now,
          metadata: buildAccountDeletionDisplayAuditMetadata(),
        });

        await applyDisplayIdentityDeletionTombstoneTx(tx, {
          userId: txUser.id,
          retained,
          changedAt: now,
        });
        await deleteAcademicIdentityForDeletedUserTx(tx, txUser.id);
        await deleteProfileBasicsAndDismissedNoticesForDeletedUserTx(tx, txUser.id);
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
          actorType: 'USER',
          actorUserId: txUser.id,
        });
      });

      return {
        state: 'DEIDENTIFIED_RETAINED',
        deletedAt: now.toISOString(),
      };
    },
  };
}
