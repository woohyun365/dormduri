import type { Prisma } from '@repo/database/client';
import type { PrismaService } from '../../platform/database/prisma.service.js';

export type AccountRecordClient =
  Pick<PrismaService, 'user'> | Pick<Prisma.TransactionClient, 'user'>;

const accountContextSelect = {
  id: true,
  emailVerifiedAt: true,
  gender: true,
  campus: true,
  deletedAt: true,
} as const satisfies Prisma.UserSelect;

export type AccountContext = Prisma.UserGetPayload<{ select: typeof accountContextSelect }>;

const accountIdentifiersSelect = {
  id: true,
  email: true,
  emailNormalized: true,
  deletedAt: true,
} as const satisfies Prisma.UserSelect;

export type AccountIdentifiers = Prisma.UserGetPayload<{
  select: typeof accountIdentifiersSelect;
}>;

// Account read port for account modules below members (profiles, retention): active state, email
// verification, and the profile basics that still live on the account row until the schema split.
// Feature domains read the same context through members.
export function findAccountContext(
  client: AccountRecordClient,
  userId: string,
): Promise<AccountContext | null> {
  return client.user.findUnique({
    where: { id: userId },
    select: accountContextSelect,
  });
}

// Account identifiers that the retained identity snapshot encrypts before de-identification.
export function findAccountIdentifiers(
  client: AccountRecordClient,
  userId: string,
): Promise<AccountIdentifiers | null> {
  return client.user.findUnique({
    where: { id: userId },
    select: accountIdentifiersSelect,
  });
}
