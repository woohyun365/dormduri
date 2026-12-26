import { Injectable } from '@nestjs/common';
import { PrismaService } from '#platform/database/prisma.service.js';
import { isRegistrationBlocked } from '#compliance/retention/registration-blocks/registration-block.repository.js';

@Injectable()
export class AuthVerificationEligibilityQuery {
  constructor(private readonly prisma: PrismaService) {}

  async signupUserExists(emailNormalized: string): Promise<boolean> {
    const existingUser = await this.prisma.userAccount.findUnique({
      where: { emailNormalized },
      select: { id: true },
    });

    return Boolean(existingUser);
  }

  /** The email of a withdrawn account that cannot open a new account yet (incident-enforcement.md IE-R5). */
  async signupBlocked(emailNormalized: string): Promise<boolean> {
    const now = await this.prisma.getDatabaseNow();
    return isRegistrationBlocked(this.prisma, { email: emailNormalized, now });
  }

  async passwordResetEligible(emailNormalized: string): Promise<boolean> {
    return Boolean(await this.findPasswordResetEligibleUserId(emailNormalized));
  }

  async findPasswordResetEligibleUserId(emailNormalized: string): Promise<string | null> {
    const user = await this.prisma.userAccount.findUnique({
      where: { emailNormalized },
      select: { id: true, deletedAt: true, emailVerifiedAt: true },
    });

    return user && !user.deletedAt && user.emailVerifiedAt ? user.id : null;
  }

  /**
   * The address a signed-in member's change code goes to: their own verified address, only while the account is not
   * withdrawn. The session never names another address.
   */
  async findChangePasswordEmail(userId: string): Promise<string | null> {
    const user = await this.prisma.userAccount.findUnique({
      where: { id: userId },
      select: { emailNormalized: true, deletedAt: true, emailVerifiedAt: true },
    });

    return user && !user.deletedAt && user.emailVerifiedAt ? user.emailNormalized : null;
  }
}
