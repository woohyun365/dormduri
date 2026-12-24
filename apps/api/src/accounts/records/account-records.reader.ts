import type { Prisma } from '@repo/database/client';
import type { Campus, Gender, UserAccountKind, UserAccountStatus } from '@repo/database/enums';
import type { PrismaService } from '../../platform/database/prisma.service.js';

export type AccountRecordClient =
  Pick<PrismaService, 'userAccount'> | Pick<Prisma.TransactionClient, 'userAccount'>;

// The active member condition on the account row (D-ADB9·D-ADB10): not deleted and a member account. Synthetic
// accounts (CD smoke, cron, Owner check) are not members, so member lists, candidates, aggregates and the legal
// revision notice targets leave them out. members wraps it for relation filters; auth, which cannot import members,
// uses it as it is.
export const activeMemberAccountWhere = {
  deletedAt: null,
  kind: 'MEMBER',
} as const satisfies Prisma.UserAccountWhereInput;

// Profile basics (gender, campus) live in the profiles-owned table; account reads return them flat with the account
// row, the same way the current-user projection reads the display and academic identity.
export const accountProfileBasicsSelect = {
  gender: true,
  campus: true,
} as const satisfies Prisma.UserProfileBasicsSelect;

const accountContextSelect = {
  id: true,
  emailVerifiedAt: true,
  deletedAt: true,
  status: true,
  suspendedUntil: true,
  kind: true,
  profileBasics: { select: accountProfileBasicsSelect },
} as const satisfies Prisma.UserAccountSelect;

export interface AccountContext {
  id: string;
  emailVerifiedAt: Date | null;
  deletedAt: Date | null;
  status: UserAccountStatus;
  suspendedUntil: Date | null;
  kind: UserAccountKind;
  gender: Gender;
  campus: Campus;
}

type AccountContextRow = Prisma.UserAccountGetPayload<{ select: typeof accountContextSelect }>;

const accountIdentifiersSelect = {
  id: true,
  email: true,
  emailNormalized: true,
  deletedAt: true,
} as const satisfies Prisma.UserAccountSelect;

export type AccountIdentifiers = Prisma.UserAccountGetPayload<{
  select: typeof accountIdentifiersSelect;
}>;

// Account read port for account modules below members (profiles): active state, email verification,
// status and kind, and the profile basics. Feature domains read the same context through members. An account
// without profile basics reads as null: either it is not a complete account, or it withdrew (the account deletion
// transaction removes the row).
export async function findAccountContext(
  client: AccountRecordClient,
  userId: string,
): Promise<AccountContext | null> {
  const row = await client.userAccount.findUnique({
    where: { id: userId },
    select: accountContextSelect,
  });
  return row ? toAccountContext(row) : null;
}

// The same context when the account is an active member (not deleted, kind MEMBER), otherwise null.
export async function findActiveMemberAccountContext(
  client: AccountRecordClient,
  userId: string,
): Promise<AccountContext | null> {
  const row = await client.userAccount.findFirst({
    where: { id: userId, ...activeMemberAccountWhere },
    select: accountContextSelect,
  });
  return row ? toAccountContext(row) : null;
}

function toAccountContext(row: AccountContextRow): AccountContext | null {
  if (!row.profileBasics) {
    return null;
  }
  return {
    id: row.id,
    emailVerifiedAt: row.emailVerifiedAt,
    deletedAt: row.deletedAt,
    status: row.status,
    suspendedUntil: row.suspendedUntil,
    kind: row.kind,
    gender: row.profileBasics.gender,
    campus: row.profileBasics.campus,
  };
}

// Account identifiers that the retained identity snapshot encrypts before de-identification. account-lifecycle registers
// this read as the source port of retention (account-identifier-source.port.ts).
export function findAccountIdentifiers(
  client: AccountRecordClient,
  userId: string,
): Promise<AccountIdentifiers | null> {
  return client.userAccount.findUnique({
    where: { id: userId },
    select: accountIdentifiersSelect,
  });
}
