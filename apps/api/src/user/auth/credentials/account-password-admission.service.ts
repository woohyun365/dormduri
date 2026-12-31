import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';
import { tooManyRequestsError } from '#platform/http/api-error.js';
import authConfig from '../config/auth.config.js';

const ACCOUNT_PASSWORD_THROTTLER = 'account-password-member';

/**
 * How often a signed-in member may give the password of the account to confirm something, as the password change is
 * limited (AU-R116). Every confirmation of one member counts together, whatever it confirms and on whatever device.
 */
@Injectable()
export class AccountPasswordAdmission {
  constructor(
    @InjectThrottlerStorage() private readonly storage: ThrottlerStorage,
    @Inject(authConfig.KEY) private readonly settings: ConfigType<typeof authConfig>,
  ) {}

  async assertAllowed(userId: string): Promise<void> {
    const windowMs = this.settings.authChangePasswordWindowSeconds * 1_000;
    const fingerprint = createHmac('sha256', this.settings.persistenceHmacSecret)
      .update(userId)
      .digest('hex');
    const result = await this.storage.increment(
      `auth:account-password:${fingerprint}`,
      windowMs,
      this.settings.authChangePasswordLimit,
      windowMs,
      ACCOUNT_PASSWORD_THROTTLER,
    );
    if (result.isBlocked) {
      throw tooManyRequestsError(
        'AUTH_ACCOUNT_PASSWORD_THROTTLED',
        '비밀번호 확인이 잠시 제한됐습니다. 잠시 후 다시 시도해 주세요.',
        { retryAfterSeconds: Math.max(1, result.timeToBlockExpire) },
      );
    }
  }
}
