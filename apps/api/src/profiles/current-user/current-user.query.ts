import { Injectable } from '@nestjs/common';
import { findUserWithDisplayIdentity } from '../../accounts/records/user-with-display-identity.reader.js';
import type { UserWithDisplayIdentityRecord } from '../../accounts/records/user-with-display-identity.select.js';
import { PrismaService } from '../../platform/database/prisma.service.js';

@Injectable()
export class CurrentUserQuery {
  constructor(private readonly prisma: PrismaService) {}

  async getUserWithDisplayIdentity(userId: string): Promise<UserWithDisplayIdentityRecord> {
    const user = await findUserWithDisplayIdentity(this.prisma, userId);

    if (!user) {
      throw new Error('[CurrentUserViewService] authenticated user not found');
    }

    return user;
  }
}
