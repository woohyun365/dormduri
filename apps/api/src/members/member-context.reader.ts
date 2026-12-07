import type { Campus } from '@repo/database/enums';
import type { Prisma } from '@repo/database/client';
import {
  findAccountContext,
  type AccountContext,
  type AccountRecordClient,
} from '../accounts/account-records.reader.js';

// Member context read port for feature domains: whether the member is active (email verified, not
// deleted), gender and campus. The reads take the caller's client so they join the caller's transaction.
// Until the account schema split they read the account row; afterwards members reads the account and the
// profile basics owners.
export type MemberContextClient = AccountRecordClient;
export type MemberContext = AccountContext;

export function findMemberContext(
  client: MemberContextClient,
  userId: string,
): Promise<MemberContext | null> {
  return findAccountContext(client, userId);
}

const memberWithIdentitiesSelect = {
  id: true,
  campus: true,
  gender: true,
  emailVerifiedAt: true,
  deletedAt: true,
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
} as const satisfies Prisma.UserSelect;

export type MemberWithIdentities = Prisma.UserGetPayload<{
  select: typeof memberWithIdentitiesSelect;
}>;

// Member context with the display name and academic identity that season registration snapshots.
export function findMemberWithIdentities(
  client: MemberContextClient,
  userId: string,
): Promise<MemberWithIdentities | null> {
  return client.user.findUnique({
    where: { id: userId },
    select: memberWithIdentitiesSelect,
  });
}

// Id of an active (not deleted) member, or null.
export async function findActiveMemberId(
  client: MemberContextClient,
  userId: string,
): Promise<string | null> {
  const member = await client.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { id: true },
  });
  return member?.id ?? null;
}

const verifiedMemberSelect = {
  id: true,
  emailVerifiedAt: true,
  gender: true,
  campus: true,
} as const satisfies Prisma.UserSelect;

export type VerifiedMember = Prisma.UserGetPayload<{ select: typeof verifiedMemberSelect }>;

// Email-verified, not deleted members of a campus in id order.
export function listVerifiedMembersOnCampus(
  client: MemberContextClient,
  campus: Campus,
): Promise<VerifiedMember[]> {
  return client.user.findMany({
    where: {
      campus,
      emailVerifiedAt: { not: null },
      deletedAt: null,
    },
    select: verifiedMemberSelect,
    orderBy: { id: 'asc' },
  });
}

export interface ActiveMemberPageInput {
  // Exclusive id cursor.
  afterUserId?: string | null;
  // Only members with a visible, live participation in this season.
  activeParticipantSeasonId?: string | null;
  take: number;
}

// One page of not-deleted members (id only) in id order.
export function listActiveMembers(
  client: MemberContextClient,
  input: ActiveMemberPageInput,
): Promise<{ id: string }[]> {
  return client.user.findMany({
    where: {
      deletedAt: null,
      ...(input.afterUserId ? { id: { gt: input.afterUserId } } : {}),
      ...(input.activeParticipantSeasonId
        ? {
            seasonParticipants: {
              some: {
                seasonId: input.activeParticipantSeasonId,
                participantStatus: { in: ['ACTIVE', 'MATCHED'] },
                hiddenByAdminAt: null,
                deactivatedAt: null,
                withdrawnAt: null,
                expiredAt: null,
              },
            },
          }
        : {}),
    },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: input.take,
  });
}
