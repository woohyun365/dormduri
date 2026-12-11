import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { DisplayIdentityNicknamePolicyService } from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import {
  createSyntheticAccount,
  resetSyntheticAccountPassword,
  type CreateSyntheticAccountInput,
  type ResetSyntheticAccountPasswordInput,
} from './synthetic-account.commands.js';

// Synthetic account commands for an operations entry point (no HTTP route). The entry point, how it runs on the user
// host and how the password is entered belong to the auth e2e verification work.
@Injectable()
export class SyntheticAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nicknamePolicy: DisplayIdentityNicknamePolicyService,
  ) {}

  create(input: CreateSyntheticAccountInput): Promise<{ userId: string }> {
    return createSyntheticAccount(
      { prisma: this.prisma, nicknamePolicy: this.nicknamePolicy },
      input,
    );
  }

  resetPassword(input: ResetSyntheticAccountPasswordInput): Promise<{ userId: string }> {
    return resetSyntheticAccountPassword(
      { prisma: this.prisma, nicknamePolicy: this.nicknamePolicy },
      input,
    );
  }
}
