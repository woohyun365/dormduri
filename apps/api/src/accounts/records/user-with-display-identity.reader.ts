import type { Prisma } from '@repo/database/client';
import type { PrismaService } from '../../platform/database/prisma.service.js';
import {
  buildUserWithDisplayIdentitySelect,
  mapUserWithDisplayIdentityProjection,
  type UserWithDisplayIdentityRecord,
} from './user-with-display-identity.select.js';

export type UserDisplayIdentityReaderClient =
  Pick<PrismaService, 'userAccount'> | Pick<Prisma.TransactionClient, 'userAccount'>;

// Account read port: the account row with its display/academic identity and dismissed notices, for the
// current-user screen and self-service identity updates in profiles. A missing row returns null so each
// caller keeps its own failure message.
export async function findUserWithDisplayIdentity(
  client: UserDisplayIdentityReaderClient,
  userId: string,
): Promise<UserWithDisplayIdentityRecord | null> {
  const user = await client.userAccount.findUnique({
    where: { id: userId },
    select: buildUserWithDisplayIdentitySelect(),
  });

  return user ? mapUserWithDisplayIdentityProjection(user) : null;
}
