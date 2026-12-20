import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { Prisma } from '@repo/database/client';
import type { VerificationCodePurpose } from '@repo/database/enums';
import authConfig from '../config/auth.config.js';
import { hashAuthPersistenceDimension } from '../persistence/auth-persistence-dimension.js';

/** The purposes whose codes and request rows are kept under a recovery address (authentication AU-R161). */
const RECOVERY_ADDRESS_PURPOSES = [
  'RECOVERY_EMAIL',
  'FIND_EMAIL',
] as const satisfies readonly VerificationCodePurpose[];

export type RecoveryEmailEraserClient = Pick<
  Prisma.TransactionClient,
  'userRecoveryEmail' | 'verificationCode' | 'verificationCodeRequestLog'
>;

/**
 * Deletes what auth keeps under a withdrawn member's email address alone: the sign-in failure row and the
 * verification codes with their request log. The withdrawal frees the address for a new account, so the rows go in
 * the withdrawal transaction (data-retention.md DR-R11). Returns the address HMAC that names the member in the
 * security events still to be moved. It also deletes a member's optional recovery email with the records kept under
 * that address (DR-R24).
 */
@Injectable()
export class AuthAddressRecordEraser {
  constructor(
    @Inject(authConfig.KEY) private readonly authSettings: ConfigType<typeof authConfig>,
  ) {}

  async eraseInTransaction(
    tx: Pick<
      Prisma.TransactionClient,
      'loginAttempt' | 'verificationCode' | 'verificationCodeRequestLog'
    >,
    emailNormalized: string,
  ): Promise<string> {
    const subjectKey = this.subjectKeyOf(emailNormalized);
    await tx.loginAttempt.deleteMany({ where: { emailNormalized } });
    await tx.verificationCode.deleteMany({ where: { subjectKey } });
    await tx.verificationCodeRequestLog.deleteMany({ where: { subjectKey } });
    return subjectKey;
  }

  /**
   * Deletes a member's recovery email with the find-email and recovery codes and request rows kept under it, and the
   * recovery codes the member asked for elsewhere. The withdrawal and the member's own deletion call it in their
   * transaction (data-retention.md DR-R24). Returns whether a recovery email was registered.
   */
  async eraseRecoveryEmailInTransaction(
    tx: RecoveryEmailEraserClient,
    userId: string,
  ): Promise<boolean> {
    const registered = await tx.userRecoveryEmail.findUnique({
      where: { userId },
      select: { emailNormalized: true },
    });
    await tx.verificationCode.deleteMany({
      where: { purpose: 'RECOVERY_EMAIL', eligibleUserId: userId },
    });
    if (!registered) {
      return false;
    }
    await tx.userRecoveryEmail.delete({ where: { userId } });
    await this.eraseRecoveryAddressRecordsInTransaction(tx, registered.emailNormalized);
    return true;
  }

  /** The codes and request rows of the two recovery purposes under one address (a replaced or deleted one). */
  async eraseRecoveryAddressRecordsInTransaction(
    tx: Pick<Prisma.TransactionClient, 'verificationCode' | 'verificationCodeRequestLog'>,
    emailNormalized: string,
  ): Promise<void> {
    const subjectKey = this.subjectKeyOf(emailNormalized);
    const purpose = { in: [...RECOVERY_ADDRESS_PURPOSES] };
    await tx.verificationCode.deleteMany({ where: { subjectKey, purpose } });
    await tx.verificationCodeRequestLog.deleteMany({ where: { subjectKey, purpose } });
  }

  private subjectKeyOf(emailNormalized: string): string {
    return hashAuthPersistenceDimension(
      'subject',
      emailNormalized,
      this.authSettings.persistenceHmacSecret,
      this.authSettings.persistenceHmacKeyVersion,
    );
  }
}
