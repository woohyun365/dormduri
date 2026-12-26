import type { Prisma } from '@repo/database/client';
import type { Campus, Gender } from '@repo/database/enums';
import { activeMemberAccountWhere } from '../../accounts/records/account-records.reader.js';
import { resolveProfileDisplayName } from '#compliance/privacy/deidentification/deidentified-display.policy.js';

// Relation fragments for feature domain queries (D-ADB9). A feature query keeps reading through its own row's account
// relation (`user`, `blockedUser`, `targetUser`, ...) but passes these fragments instead of naming account or profile
// basics columns, and reads the result through the conversion functions below. The fragments are Prisma input values
// and take no client, so they join the caller's query and transaction.

// Withdrawal state of a related member.
export const memberStateRelationSelect = {
  select: { deletedAt: true },
} as const satisfies Prisma.UserAccountDefaultArgs;

// Withdrawal state and id of a related member.
export const memberRefRelationSelect = {
  select: { id: true, deletedAt: true },
} as const satisfies Prisma.UserAccountDefaultArgs;

// Spread inside a relation `select` that also reads profiles-owned identity (display name, ...).
export const memberRefSelectFields = {
  id: true,
  deletedAt: true,
} as const satisfies Prisma.UserAccountSelect;

// Withdrawal state, id and profile basics (gender, campus) of a related member.
export const memberBasicsRelationSelect = {
  select: {
    id: true,
    deletedAt: true,
    profileBasics: { select: { gender: true, campus: true } },
  },
} as const satisfies Prisma.UserAccountDefaultArgs;

// Withdrawal state and display name of a related member, for a feature that shows who did something (a notification
// sender, ...). Read the result with `toMemberDisplayName`.
export const memberDisplayNameRelationSelect = {
  select: { deletedAt: true, displayIdentity: { select: { nickname: true } } },
} as const satisfies Prisma.UserAccountDefaultArgs;

export type MemberDisplayNameRecord = Prisma.UserAccountGetPayload<
  typeof memberDisplayNameRelationSelect
>;

export interface MemberStateRecord {
  deletedAt: Date | null;
}

export type MemberBasicsRecord = Prisma.UserAccountGetPayload<typeof memberBasicsRelationSelect>;

export interface MemberBasics {
  id: string;
  deletedAt: Date | null;
  gender: Gender;
  campus: Campus;
}

export interface MemberProfileBasicsInput {
  campus: Campus;
  gender: Gender;
}

// Whether the related member withdrew (a deleted account row that retention keeps until purge).
export function isWithdrawnMember(member: MemberStateRecord): boolean {
  return member.deletedAt !== null;
}

// When the related member withdrew, or null (also for a relation the caller did not select).
export function memberWithdrawnAt(member: MemberStateRecord | null | undefined): Date | null {
  return member?.deletedAt ?? null;
}

// The name other members see. A member who withdrew, and an account that is gone (null), show the withdrawn display of
// compliance/privacy/deidentification/deidentified-display.policy.ts.
export function toMemberDisplayName(member: MemberDisplayNameRecord | null | undefined): string {
  return resolveProfileDisplayName({
    deletedOrDeidentified: !member,
    deletedAt: member?.deletedAt,
    displayName: member?.displayIdentity?.nickname,
  });
}

// The related member's basics, flat. Every account gets its profile basics row in the same transaction that creates
// it and keeps it until withdrawal, so the caller checks `isWithdrawnMember` first and a missing row on an active member
// is a broken invariant.
export function toMemberBasics(member: MemberBasicsRecord): MemberBasics {
  if (!member.profileBasics) {
    throw new Error('[members] account has no profile basics');
  }
  return {
    id: member.id,
    deletedAt: member.deletedAt,
    gender: member.profileBasics.gender,
    campus: member.profileBasics.campus,
  };
}

// An active member: not withdrawn and a member account (synthetic accounts are left out, D-ADB10). With `basics` the
// member also has that campus and gender. The account condition is the one accounts owns, so the member relation
// filters, counts and candidate pages here and the auth notice targets share one rule.
export function activeMemberWhere(basics?: MemberProfileBasicsInput): Prisma.UserAccountWhereInput {
  return {
    ...activeMemberAccountWhere,
    ...(basics ? memberProfileBasicsWhere(basics) : {}),
  };
}

// A member of that campus and gender. Only active members are matched this way: the account deletion transaction
// removes the profile basics row, so a read that must also find a withdrawn member matches on the season
// participation's snapshot (`campusCodeSnapshot`, `genderSnapshot`).
function memberProfileBasicsWhere(basics: MemberProfileBasicsInput): Prisma.UserAccountWhereInput {
  return {
    profileBasics: { is: { campus: basics.campus, gender: basics.gender } },
  };
}
