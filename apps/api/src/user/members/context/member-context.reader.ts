import type { Campus, Gender } from '@repo/database/enums';
import type { Prisma } from '@repo/database/client';
import {
  accountProfileBasicsSelect,
  activeMemberAccountWhere,
  findAccountContext,
  findActiveMemberAccountContext,
  type AccountContext,
  type AccountRecordClient,
} from '../../accounts/records/account-records.reader.js';
import { resolveAccountRestriction } from '../../auth/sessions/account-restriction.policy.js';

// Member context read port for feature domains: whether the member is active (email verified, not
// deleted), gender and campus. The reads take the caller's client so they join the caller's transaction.
// They read the account row and its profile basics (profiles-owned table) and return them flat.
export type MemberContextClient = AccountRecordClient;
export type MemberContext = AccountContext;

// The actor's own context (or any account by id, withdrawn included; the caller reads `deletedAt`).
export function findMemberContext(
  client: MemberContextClient,
  userId: string,
): Promise<MemberContext | null> {
  return findAccountContext(client, userId);
}

// Another member that the actor targets (chat or match counterpart): null unless an active member, so a withdrawn
// or synthetic account is not found (D-ADB10).
export function findActiveMemberContext(
  client: MemberContextClient,
  userId: string,
): Promise<MemberContext | null> {
  return findActiveMemberAccountContext(client, userId);
}

// When the member withdrew; null for a member who has not, and for an id without an account row. A withdrawn account has
// no profile basics, so `findMemberContext` reads it as null too.
export async function findMemberWithdrawnAt(
  client: MemberContextClient,
  userId: string,
): Promise<Date | null> {
  const row = await client.userAccount.findUnique({
    where: { id: userId },
    select: { deletedAt: true },
  });
  return row?.deletedAt ?? null;
}

// Which of these members withdrew. An id without an account row counts too: a member's row goes only some time after the
// withdrawal, so a caller that still has the id shows the withdrawn display.
export async function findWithdrawnMemberIds(
  client: MemberContextClient,
  userIds: readonly string[],
): Promise<ReadonlySet<string>> {
  if (userIds.length === 0) return new Set();
  const present = await client.userAccount.findMany({
    where: { id: { in: [...userIds] }, deletedAt: null },
    select: { id: true },
  });
  const presentIds = new Set(present.map(({ id }) => id));
  return new Set(userIds.filter((id) => !presentIds.has(id)));
}

// The sign-in address of a member a mail goes to: null unless an active member, so a withdrawn or synthetic account gets
// none. A suspended member still has one.
export async function findActiveMemberEmail(
  client: MemberContextClient,
  userId: string,
): Promise<string | null> {
  const account = await client.userAccount.findFirst({
    where: { id: userId, ...activeMemberAccountWhere },
    select: { email: true },
  });
  return account?.email ?? null;
}

// Whether the member cannot use the account at `now` (the database clock), by the judgment sign-in uses. An id without an
// account row is restricted too: nothing opens for it.
export async function isMemberRestricted(
  client: MemberContextClient,
  userId: string,
  now: Date,
): Promise<boolean> {
  const account = await client.userAccount.findUnique({
    where: { id: userId },
    select: { status: true, suspendedUntil: true },
  });
  return account === null || resolveAccountRestriction(account, now) !== null;
}

const memberWithIdentitiesSelect = {
  id: true,
  emailVerifiedAt: true,
  deletedAt: true,
  profileBasics: { select: accountProfileBasicsSelect },
  displayIdentity: {
    select: {
      userId: true,
      nickname: true,
      nicknameNormalized: true,
    },
  },
  academicIdentity: {
    select: {
      userId: true,
      collegeCode: true,
      birthYear: true,
    },
  },
} as const satisfies Prisma.UserAccountSelect;

type MemberWithIdentitiesRow = Prisma.UserAccountGetPayload<{
  select: typeof memberWithIdentitiesSelect;
}>;

export type MemberWithIdentities = Omit<MemberWithIdentitiesRow, 'profileBasics'> & {
  gender: Gender;
  campus: Campus;
};

// Member context with the display name and academic identity that season registration snapshots.
export async function findMemberWithIdentities(
  client: MemberContextClient,
  userId: string,
): Promise<MemberWithIdentities | null> {
  const row = await client.userAccount.findUnique({
    where: { id: userId },
    select: memberWithIdentitiesSelect,
  });
  if (!row?.profileBasics) {
    return null;
  }
  const { profileBasics, ...rest } = row;
  return { ...rest, gender: profileBasics.gender, campus: profileBasics.campus };
}

const verifiedMemberSelect = {
  id: true,
  emailVerifiedAt: true,
  profileBasics: { select: accountProfileBasicsSelect },
} as const satisfies Prisma.UserAccountSelect;

export interface VerifiedMember {
  id: string;
  emailVerifiedAt: Date | null;
  gender: Gender;
  campus: Campus;
}

// Email-verified active members (not deleted, member accounts) of a campus in id order.
export async function listVerifiedMembersOnCampus(
  client: MemberContextClient,
  campus: Campus,
): Promise<VerifiedMember[]> {
  const rows = await client.userAccount.findMany({
    where: {
      ...activeMemberAccountWhere,
      emailVerifiedAt: { not: null },
      profileBasics: { is: { campus } },
    },
    select: verifiedMemberSelect,
    orderBy: { id: 'asc' },
  });
  return rows.flatMap((row) =>
    row.profileBasics
      ? [
          {
            id: row.id,
            emailVerifiedAt: row.emailVerifiedAt,
            gender: row.profileBasics.gender,
            campus: row.profileBasics.campus,
          },
        ]
      : [],
  );
}
