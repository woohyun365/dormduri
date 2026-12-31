import type { Prisma } from '@repo/database/client';
import type { Campus } from '@repo/database/enums';
import { findMembersSeenBetween } from '@repo/database/sql';
import { MEMBER_ACTIVITY_EVENT_TYPES } from './member-activity.policy.js';

type ActivityReadClient = Pick<Prisma.TransactionClient, 'userAccount' | '$queryRawTyped'>;

/** From one time up to, not including, another. */
export interface TimeSpan {
  readonly from: Date;
  readonly until: Date;
}

export interface SeenMember {
  readonly userId: string;
  readonly campus: string | null;
  readonly signedUpAt: Date;
}

/**
 * Accounts the numbers are about: members, without the accounts the service checks itself with (AC-R18) and without those
 * who asked not to be counted (docs/policies/operational-observability.md OO-R6).
 */
const COUNTED = { kind: 'MEMBER', uncountedAt: null } as const;

/** Counted members who used the service in the span and have not withdrawn since. */
export function findSeenMembers(
  client: ActivityReadClient,
  { from, until }: TimeSpan,
): Promise<SeenMember[]> {
  return client.$queryRawTyped<findMembersSeenBetween.Result>(
    findMembersSeenBetween(from, until, [...MEMBER_ACTIVITY_EVENT_TYPES]),
  );
}

/** Counted members whose account was made in the span, withdrawn since or not. A withdrawn member has no campus any more. */
export async function findSignedUpMembers(
  client: ActivityReadClient,
  { from, until }: TimeSpan,
): Promise<{ userId: string; campus: Campus | null }[]> {
  const rows = await client.userAccount.findMany({
    where: { ...COUNTED, createdAt: { gte: from, lt: until } },
    select: { id: true, profileBasics: { select: { campus: true } } },
  });
  return rows.map(({ id, profileBasics }) => ({
    userId: id,
    campus: profileBasics?.campus ?? null,
  }));
}

export function countWithdrawnMembers(
  client: ActivityReadClient,
  { from, until }: TimeSpan,
): Promise<number> {
  return client.userAccount.count({
    where: { ...COUNTED, deletedAt: { gte: from, lt: until } },
  });
}

/** Every account that is not counted. There are a handful, so a feature leaves them out by id. */
export async function findUncountedAccountIds(
  client: Pick<Prisma.TransactionClient, 'userAccount'>,
): Promise<string[]> {
  const rows = await client.userAccount.findMany({
    where: { NOT: COUNTED },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}
