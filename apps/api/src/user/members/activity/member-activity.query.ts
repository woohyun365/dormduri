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

/** Members who used the service in the span and have not withdrawn since. Check accounts are left out (AC-R18). */
export function findSeenMembers(
  client: ActivityReadClient,
  { from, until }: TimeSpan,
): Promise<SeenMember[]> {
  return client.$queryRawTyped<findMembersSeenBetween.Result>(
    findMembersSeenBetween(from, until, [...MEMBER_ACTIVITY_EVENT_TYPES]),
  );
}

/** Members whose account was made in the span, withdrawn since or not. A withdrawn member has no campus any more. */
export async function findSignedUpMembers(
  client: ActivityReadClient,
  { from, until }: TimeSpan,
): Promise<{ userId: string; campus: Campus | null }[]> {
  const rows = await client.userAccount.findMany({
    where: { kind: 'MEMBER', createdAt: { gte: from, lt: until } },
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
    where: { kind: 'MEMBER', deletedAt: { gte: from, lt: until } },
  });
}

/** The accounts the service checks itself with. There are a handful, so a feature leaves them out by id. */
export async function findCheckAccountIds(
  client: Pick<Prisma.TransactionClient, 'userAccount'>,
): Promise<string[]> {
  const rows = await client.userAccount.findMany({
    where: { kind: { not: 'MEMBER' } },
    select: { id: true },
  });
  return rows.map(({ id }) => id);
}
