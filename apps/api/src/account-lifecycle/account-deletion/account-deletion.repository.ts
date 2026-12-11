import type { Prisma } from '@repo/database/client';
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
  passwordCredential: { select: { passwordHash: true } },
  profileBasics: { select: { campus: true } },
} as const satisfies Prisma.UserAccountSelect;

export const accountDeletionTransactionUserSelect = {
  id: true,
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

// The account with its campus and stored password hash. A withdrawn account has no credential row (deletion
// removes it), so `passwordHash` is null there.
export interface AccountDeletionUser {
  id: string;
  deletedAt: Date | null;
  campus: Campus;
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
type AccountDeletionParticipantReader =
  Pick<PrismaService, 'seasonParticipant'> | Pick<Prisma.TransactionClient, 'seasonParticipant'>;

export async function findAccountDeletionUser(
  client: AccountDeletionUserReader,
  userId: string,
): Promise<AccountDeletionUser | null> {
  const row = await client.userAccount.findUnique({
    where: { id: userId },
    select: accountDeletionUserSelect,
  });
  if (!row?.profileBasics) {
    return null;
  }
  return {
    id: row.id,
    deletedAt: row.deletedAt,
    campus: row.profileBasics.campus,
    passwordHash: row.passwordCredential?.passwordHash ?? null,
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

export function revokeActiveAuthSessionsForDeletedUserTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; revokedAt: Date },
) {
  return tx.authSession.updateMany({
    where: {
      userId: input.userId,
      revokedAt: null,
    },
    data: {
      revokedAt: input.revokedAt,
    },
  });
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
