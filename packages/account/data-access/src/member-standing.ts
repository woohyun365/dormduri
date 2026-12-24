import { normalizeEmail } from '@repo/account-contract';
import type { Prisma, UserAccountStatus } from '@repo/database/client';

/** What an operator's action on a member depends on: whether the account is there, open to use, and whose it is. */
export interface MemberStanding {
  readonly status: UserAccountStatus;
  /** Null for a withdrawn member, as in the member detail. */
  readonly suspendedUntil: Date | null;
  readonly withdrawn: boolean;
  /** An account we made ourselves for monitoring (docs/policies/account-core.md AC-R18). */
  readonly synthetic: boolean;
  /** Cannot sign in now because of a suspension or a ban. A suspension that ran out no longer counts, as at the login. */
  readonly restricted: boolean;
  /** Whether the address is the member's school email, compared as sign-up compares addresses. */
  ownsEmail(address: string): boolean;
}

/** Null when no account has this id. The email itself stays here. */
export async function readMemberStanding(
  client: Pick<Prisma.TransactionClient, 'userAccount'>,
  userId: string,
  now: Date,
): Promise<MemberStanding | null> {
  const account = await client.userAccount.findUnique({
    where: { id: userId },
    select: {
      kind: true,
      status: true,
      suspendedUntil: true,
      deletedAt: true,
      emailNormalized: true,
    },
  });
  if (!account) return null;
  const { kind, status, suspendedUntil, deletedAt, emailNormalized } = account;
  const withdrawn = deletedAt !== null;
  return {
    status,
    suspendedUntil: withdrawn ? null : suspendedUntil,
    withdrawn,
    synthetic: kind !== 'MEMBER',
    restricted:
      !withdrawn &&
      (status === 'BANNED' ||
        (status === 'SUSPENDED' && (suspendedUntil === null || suspendedUntil > now))),
    ownsEmail: (address) => !withdrawn && normalizeEmail(address) === emailNormalized,
  };
}
