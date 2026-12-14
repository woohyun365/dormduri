import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import type { Prisma } from '@repo/database/client';
import authConfig from '../config/auth.config.js';
import { hashAuthPersistenceDimension } from '../persistence/auth-persistence-dimension.js';

/**
 * Deletes what auth keeps under a withdrawn member's email address alone: the sign-in failure row and the
 * verification codes with their request log. The withdrawal frees the address for a new account, so the rows go in
 * the withdrawal transaction (data-retention.md DR-R11). Returns the address HMAC that names the member in the
 * security events still to be moved.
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
    const subjectKey = hashAuthPersistenceDimension(
      'subject',
      emailNormalized,
      this.authSettings.persistenceHmacSecret,
      this.authSettings.persistenceHmacKeyVersion,
    );
    await tx.loginAttempt.deleteMany({ where: { emailNormalized } });
    await tx.verificationCode.deleteMany({ where: { subjectKey } });
    await tx.verificationCodeRequestLog.deleteMany({ where: { subjectKey } });
    return subjectKey;
  }
}
