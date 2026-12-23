import type { Prisma } from '@repo/database/client';
import type { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import type { Campus } from '@repo/database/enums';
import {
  buildDeletedDisplayIdentityNormalized,
  buildDeletedEmail,
  buildSeasonParticipantProfileDeidentificationData,
} from './account-deletion-deidentification.mapper.js';

const accountDeletionUserSelect = {
  id: true,
  deletedAt: true,
  profileBasics: { select: { campus: true } },
} as const satisfies Prisma.UserAccountSelect;

export const accountDeletionTransactionUserSelect = {
  id: true,
  emailNormalized: true,
  deletedAt: true,
  displayIdentity: {
    select: {
      nickname: true,
      nicknameNormalized: true,
    },
  },
} as const;

export const accountDeletionParticipantSelect = {
  id: true,
  participationIntent: true,
  registeredAt: true,
  declinedAt: true,
  dormitoryId: true,
  dormitorySelectionState: true,
  participantStatus: true,
  hiddenByAdminAt: true,
  deactivatedAt: true,
  profile: { select: { participantId: true } },
} as const;

// The account with its campus and stored password hash. A withdrawn account has no credential row and no profile
// basics row (deletion removes both), so `passwordHash` and `campus` are null there.
export interface AccountDeletionUser {
  id: string;
  deletedAt: Date | null;
  campus: Campus | null;
  passwordHash: string | null;
}

export type AccountDeletionTransactionUser = Prisma.UserAccountGetPayload<{
  select: typeof accountDeletionTransactionUserSelect;
}>;

export type AccountDeletionParticipant = Prisma.SeasonParticipantGetPayload<{
  select: typeof accountDeletionParticipantSelect;
}>;

interface RetainedDeletionIdentity {
  anonymizedActorKey: string;
  displayLabel: string;
}

type AccountDeletionUserReader =
  Pick<PrismaService, 'userAccount'> | Pick<Prisma.TransactionClient, 'userAccount'>;
type AccountDeletionPrecheckReader = Pick<PrismaService, 'userAccount' | 'userPasswordCredential'>;
type AccountDeletionParticipantReader =
  Pick<PrismaService, 'seasonParticipant'> | Pick<Prisma.TransactionClient, 'seasonParticipant'>;

// Reads the credential before the account row, outside a transaction. A deletion removes the credential and stamps
// `deletedAt` in one commit, so a second request from the same user that sees no credential then sees the account as
// withdrawn (ACCOUNT_ALREADY_DELETED). A nested select would read the credential after the account row and could pair
// a removed credential with a not yet withdrawn account.
export async function findAccountDeletionUser(
  client: AccountDeletionPrecheckReader,
  userId: string,
): Promise<AccountDeletionUser | null> {
  const credential = await client.userPasswordCredential.findUnique({
    where: { userId },
    select: { passwordHash: true },
  });
  const row = await client.userAccount.findUnique({
    where: { id: userId },
    select: accountDeletionUserSelect,
  });
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    deletedAt: row.deletedAt,
    campus: row.profileBasics?.campus ?? null,
    passwordHash: credential?.passwordHash ?? null,
  };
}

export function findAccountDeletionTransactionUser(
  client: AccountDeletionUserReader,
  userId: string,
): Promise<AccountDeletionTransactionUser | null> {
  return client.userAccount.findUnique({
    where: { id: userId },
    select: accountDeletionTransactionUserSelect,
  });
}

export function findAccountDeletionCurrentParticipant(
  client: AccountDeletionParticipantReader,
  input: { seasonId: string; userId: string },
): Promise<AccountDeletionParticipant | null> {
  return client.seasonParticipant.findUnique({
    where: {
      seasonId_userId: input,
    },
    select: accountDeletionParticipantSelect,
  });
}

export async function revokeActiveAuthSessionsForDeletedUserTx(
  tx: Prisma.TransactionClient,
  sessionEndSignal: Pick<AccountSessionEndSignal, 'send'>,
  input: { userId: string; revokedAt: Date },
) {
  const revoked = await tx.authSession.updateMany({
    where: {
      userId: input.userId,
      revokedAt: null,
    },
    data: {
      revokedAt: input.revokedAt,
    },
  });
  if (revoked.count > 0) await sessionEndSignal.send(tx, [input.userId]);
  return revoked;
}

// The member's legal revision notice mails still waiting for their turn end SUPERSEDED with their
// encrypted envelope, which holds the email, cleared in the deletion transaction, so no copy of the
// address waits up to the member count / 5 seconds for its turn (docs/policies/data-retention.md). A
// password change notice is left to go out: it tells the owner of the address that the password changed.
export function supersedePendingLegalRevisionNoticeMailsForDeletedUserTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; supersededAt: Date },
) {
  return tx.authMailOutboxEvent.updateMany({
    where: {
      targetUserId: input.userId,
      mailKind: 'LEGAL_REVISION_NOTICE',
      status: 'PENDING',
    },
    data: {
      status: 'SUPERSEDED',
      payloadCiphertext: null,
      payloadIv: null,
      payloadAuthTag: null,
      completedAt: input.supersededAt,
      updatedAt: input.supersededAt,
    },
  });
}

export function applyDisplayIdentityDeletionTombstoneTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; retained: RetainedDeletionIdentity; changedAt: Date },
) {
  return tx.userDisplayIdentity.updateMany({
    where: { userId: input.userId },
    data: {
      nickname: input.retained.displayLabel,
      nicknameNormalized: buildDeletedDisplayIdentityNormalized(input.retained),
      nicknameChangedAt: input.changedAt,
    },
  });
}

export async function deleteAcademicIdentityForDeletedUserTx(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  await tx.userAcademicIdentity.deleteMany({
    where: { userId },
  });

  await tx.userAcademicIdentityChangeAllowance.deleteMany({
    where: { userId },
  });
}

// The profile basics (gender, campus), the dismissed notices and the nickname review items are deleted at withdrawal, not
// kept until purge (docs/policies/data-retention.md). Reads that show a withdrawn counterpart decide withdrawal first and take the
// campus and gender from the season participation snapshot.
export async function deleteProfileBasicsNoticesAndReviewItemsForDeletedUserTx(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  await tx.userProfileBasics.deleteMany({
    where: { userId },
  });

  await tx.userDismissedNotice.deleteMany({
    where: { userId },
  });

  await tx.noticeDismissal.deleteMany({
    where: { userId },
  });

  await tx.nicknameReviewItem.deleteMany({
    where: { userId },
  });
}

export function minimizeSeasonParticipantProfilesForDeletedUserTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; retained: RetainedDeletionIdentity },
) {
  return tx.seasonParticipantProfile.updateMany({
    where: { participant: { userId: input.userId } },
    data: buildSeasonParticipantProfileDeidentificationData(input.retained),
  });
}

// De-identifies the account row and removes its password credential, so no sign-in path can use the account again
// (the credential table holds the only secret; D-ADB2).
export async function markAccountDeletedTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; retained: RetainedDeletionIdentity; deletedAt: Date },
) {
  const deletedEmail = buildDeletedEmail(input.retained);

  await tx.userPasswordCredential.deleteMany({
    where: { userId: input.userId },
  });
  return tx.userAccount.update({
    where: { id: input.userId },
    data: {
      email: deletedEmail,
      emailNormalized: deletedEmail,
      emailVerifiedAt: null,
      deletedAt: input.deletedAt,
    },
    select: { id: true },
  });
}
