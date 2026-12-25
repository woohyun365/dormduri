import type { Prisma } from '@repo/database/client';
import { PrismaService } from '../../../platform/database/prisma.service.js';
import type { UserDisplayIdentityRecord } from '../../../accounts/records/user-with-display-identity.select.js';
import type { ParsedDisplayIdentityNickname as SharedParsedDisplayIdentityNickname } from '@repo/account-contract';
import { Injectable } from '@nestjs/common';

export type ParsedDisplayIdentityNickname = Extract<
  SharedParsedDisplayIdentityNickname,
  { ok: true }
>;

export type UserDisplayIdentityClient =
  | Pick<PrismaService, 'userDisplayIdentity'>
  | Pick<Prisma.TransactionClient, 'userDisplayIdentity'>;

@Injectable()
export class DisplayIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findNicknameOwner(
    nicknameNormalized: string,
    client: UserDisplayIdentityClient = this.prisma,
  ): Promise<string | null> {
    const identity = await client.userDisplayIdentity.findUnique({
      where: { nicknameNormalized },
      select: { userId: true },
    });

    return identity?.userId ?? null;
  }
}

export function assertDisplayIdentity(
  displayIdentity: UserDisplayIdentityRecord | null,
): UserDisplayIdentityRecord {
  if (!displayIdentity) {
    throw new Error('[CurrentUserService] user display identity row is required');
  }
  return displayIdentity;
}

export function isSameNickname(
  displayIdentity: UserDisplayIdentityRecord,
  parsedNickname: ParsedDisplayIdentityNickname,
) {
  return (
    displayIdentity.nickname === parsedNickname.value &&
    displayIdentity.nicknameNormalized === parsedNickname.normalized
  );
}
