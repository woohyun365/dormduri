import type { Prisma, UserAccountStatus } from '@repo/database/client';
import type { SessionEndSignal } from './session-end.js';

export type MemberRestrictionClient = Pick<
  Prisma.TransactionClient,
  'userAccount' | 'accountChangeEvent' | '$queryRawTyped'
>;

export interface MemberRestrictionWrite {
  readonly userId: string;
  /** What the sanctions in force call for; `until` is null for a restriction without an end. */
  readonly restriction: { readonly status: UserAccountStatus; readonly until: Date | null };
  /** The admin audit row the caller wrote first in the same transaction, or null when a suspension ran out. */
  readonly operatorAuditEventId: string | null;
  /** Database time of the caller's transaction. */
  readonly now: Date;
  readonly sessionEndSignal: SessionEndSignal;
}

/** The change record of each state: none of them names the operator, the reason or the period. */
const CHANGE_TYPES = {
  ACTIVE: 'SUSPENSION_ENDED',
  SUSPENDED: 'ACCOUNT_SUSPENDED',
  BANNED: 'ACCOUNT_BANNED',
} as const satisfies Record<UserAccountStatus, string>;

/**
 * Brings the account of a member in line with the sanctions in force and records the change. A restriction signals the
 * user API to close the open connections (docs/policies/authentication.md AU-R163). The session rows stay: a restricted
 * member's session reaches only the routes of AU-R164, and one that has not expired works in full again when the
 * restriction ends. A member who has withdrawn and one already in that state get no write. True when the account changed.
 */
export async function applyMemberRestriction(
  tx: MemberRestrictionClient,
  { userId, restriction, operatorAuditEventId, now, sessionEndSignal }: MemberRestrictionWrite,
): Promise<boolean> {
  const { status, until } = restriction;
  const account = await tx.userAccount.findUnique({
    where: { id: userId },
    select: { status: true, suspendedUntil: true, deletedAt: true },
  });
  if (account === null || account.deletedAt !== null) return false;
  if (
    account.status === status &&
    (account.suspendedUntil?.getTime() ?? null) === (until?.getTime() ?? null)
  ) {
    return false;
  }

  const { count } = await tx.userAccount.updateMany({
    where: { id: userId, deletedAt: null },
    data: { status, suspendedUntil: until, updatedAt: now },
  });
  if (count !== 1) return false;
  await tx.accountChangeEvent.create({
    data: {
      userId,
      type: CHANGE_TYPES[status],
      actorType: operatorAuditEventId === null ? 'SYSTEM' : 'ADMIN',
      operatorAuditEventId,
      createdAt: now,
    },
    select: { id: true },
  });
  if (status !== 'ACTIVE') await sessionEndSignal.send(tx, [userId]);
  return true;
}

/** Whether the member still has an account. One that has withdrawn, or whose row is gone, has none. */
export async function isActiveMember(
  client: Pick<MemberRestrictionClient, 'userAccount'>,
  userId: string,
): Promise<boolean> {
  const account = await client.userAccount.findUnique({
    where: { id: userId },
    select: { deletedAt: true },
  });
  return account !== null && account.deletedAt === null;
}

/** Members whose account still says suspended after the suspension ran out. */
export async function findEndedSuspensionUserIds(
  client: Pick<MemberRestrictionClient, 'userAccount'>,
  now: Date,
): Promise<string[]> {
  const accounts = await client.userAccount.findMany({
    where: { status: 'SUSPENDED', suspendedUntil: { lte: now }, deletedAt: null },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  return accounts.map(({ id }) => id);
}
