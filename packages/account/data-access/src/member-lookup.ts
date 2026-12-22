import { normalizeDisplayIdentityNickname, normalizeEmail } from '@repo/account-contract';
import type { Prisma } from '@repo/database/client';

export type MemberLookupClient = Pick<
  Prisma.TransactionClient,
  'userAccount' | 'userDisplayIdentity'
>;

/** The member whose school email is exactly this one; a withdrawn member is not found. */
export async function findMemberIdByEmail(
  tx: Pick<MemberLookupClient, 'userAccount'>,
  email: string,
): Promise<string | null> {
  const account = await tx.userAccount.findFirst({
    where: { emailNormalized: normalizeEmail(email), deletedAt: null },
    select: { id: true },
  });
  return account?.id ?? null;
}

/** The member whose nickname is exactly this one, compared as sign-up compares nicknames; never a withdrawn member. */
export async function findMemberIdByNickname(
  tx: Pick<MemberLookupClient, 'userDisplayIdentity'>,
  nickname: string,
): Promise<string | null> {
  const identity = await tx.userDisplayIdentity.findFirst({
    where: {
      nicknameNormalized: normalizeDisplayIdentityNickname(nickname),
      user: { deletedAt: null },
    },
    select: { userId: true },
  });
  return identity?.userId ?? null;
}
