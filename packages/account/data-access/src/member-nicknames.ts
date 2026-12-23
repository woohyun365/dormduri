import type { Prisma } from '@repo/database/client';

export type MemberNicknameClient = Pick<Prisma.TransactionClient, 'userDisplayIdentity'>;

/** Ids one query names; well below the bind parameter limit of PostgreSQL. */
const IDS_PER_QUERY = 5_000;

/** The nickname of a member who has not withdrawn. */
export interface MemberNickname {
  readonly userId: string;
  readonly nickname: string;
  /** `updatedAt` of the display identity row; every change of the nickname moves it. */
  readonly identityUpdatedAt: Date;
  /** An account the team made for checks, not a member's own. */
  readonly synthetic: boolean;
}

const NICKNAME_SELECT = {
  userId: true,
  nickname: true,
  updatedAt: true,
  user: { select: { kind: true } },
} as const satisfies Prisma.UserDisplayIdentitySelect;

/** One page of every member's nickname in the order of the member ids; the next page starts after its last id. */
export async function readMemberNicknamePage(
  client: MemberNicknameClient,
  afterUserId: string | null,
  limit: number,
): Promise<MemberNickname[]> {
  const rows = await client.userDisplayIdentity.findMany({
    where: {
      user: { deletedAt: null },
      ...(afterUserId === null ? {} : { userId: { gt: afterUserId } }),
    },
    orderBy: { userId: 'asc' },
    take: limit,
    select: NICKNAME_SELECT,
  });
  return rows.map(toMemberNickname);
}

/** The nicknames of these members; one who withdrew is left out. */
export async function readMemberNicknames(
  client: MemberNicknameClient,
  userIds: readonly string[],
): Promise<MemberNickname[]> {
  const members: MemberNickname[] = [];
  for (let start = 0; start < userIds.length; start += IDS_PER_QUERY) {
    const rows = await client.userDisplayIdentity.findMany({
      where: {
        userId: { in: userIds.slice(start, start + IDS_PER_QUERY) },
        user: { deletedAt: null },
      },
      select: NICKNAME_SELECT,
    });
    members.push(...rows.map(toMemberNickname));
  }
  return members;
}

function toMemberNickname(
  row: Prisma.UserDisplayIdentityGetPayload<{ select: typeof NICKNAME_SELECT }>,
): MemberNickname {
  return {
    userId: row.userId,
    nickname: row.nickname,
    identityUpdatedAt: row.updatedAt,
    synthetic: row.user.kind !== 'MEMBER',
  };
}
