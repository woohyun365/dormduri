import { Injectable } from '@nestjs/common';
import { AccountSessionEndSignal } from '../../auth/sessions/account-session-end-signal.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { DisplayIdentityNicknamePolicyService } from '../../profiles/identity/display/display-identity-nickname-policy.service.js';
import {
  createSyntheticAccount,
  resetSyntheticAccountPassword,
  type CreateSyntheticAccountInput,
  type ResetSyntheticAccountPasswordInput,
} from './synthetic-account.commands.js';

// Synthetic account commands for an operations entry point (no HTTP route). The entry point is the one-off CLI
// (synthetic-account.cli.ts) that the user host SSM document dormduri-api-synthetic-account runs; it receives an Argon2id
// hash made on the Owner PC, never the plain password.
@Injectable()
export class SyntheticAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nicknamePolicy: DisplayIdentityNicknamePolicyService,
    private readonly sessionEndSignal: AccountSessionEndSignal,
  ) {}

  create(input: CreateSyntheticAccountInput): Promise<{ userId: string }> {
    return createSyntheticAccount(this.commandDeps(), input);
  }

  resetPassword(input: ResetSyntheticAccountPasswordInput): Promise<{ userId: string }> {
    return resetSyntheticAccountPassword(this.commandDeps(), input);
  }

  private commandDeps() {
    return {
      prisma: this.prisma,
      nicknamePolicy: this.nicknamePolicy,
      sessionEndSignal: this.sessionEndSignal,
    };
  }
}
