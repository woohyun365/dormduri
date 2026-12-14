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

// Id of an active member (not deleted, a member account), or null. The callers look up another member (the
// profile mismatch feedback target), so a synthetic account is not found (D-ADB10).
export async function findActiveMemberId(
  client: MemberContextClient,
  userId: string,
): Promise<string | null> {
  const member = await client.userAccount.findFirst({
    where: { id: userId, ...activeMemberAccountWhere },
    select: { id: true },
  });
  return member?.id ?? null;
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

export interface ActiveMemberPageInput {
  // Exclusive id cursor.
  afterUserId?: string | null;
  // Only members with a season participation matching this filter; the caller owns the condition.
  participantFilter?: Prisma.SeasonParticipantWhereInput | null;
  take: number;
}

// One page of active members (not deleted, member accounts; id only) in id order.
export function listActiveMembers(
  client: MemberContextClient,
  input: ActiveMemberPageInput,
): Promise<{ id: string }[]> {
  return client.userAccount.findMany({
    where: {
      ...activeMemberAccountWhere,
      ...(input.afterUserId ? { id: { gt: input.afterUserId } } : {}),
      ...(input.participantFilter ? { seasonParticipants: { some: input.participantFilter } } : {}),
    },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: input.take,
  });
}
