import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectThrottlerStorage, type ThrottlerStorage } from '@nestjs/throttler';

// The same storage and budget as the signup nickname validation (authentication AU-R116), counted per member.
const CURRENT_USER_NICKNAME_CHECK_LIMIT = 20;
const CURRENT_USER_NICKNAME_CHECK_WINDOW_MS = 60_000;
const CURRENT_USER_NICKNAME_CHECK_THROTTLER = 'current-user-nickname-check';

@Injectable()
export class CurrentUserNicknameCheckAdmissionService {
  constructor(@InjectThrottlerStorage() private readonly storage: ThrottlerStorage) {}

  /** Spends one check of the member's budget; returns Retry-After seconds when the budget is spent. */
  async consume(userId: string): Promise<number | null> {
    const fingerprint = createHash('sha256').update(userId).digest('hex');
    const result = await this.storage.increment(
      `profiles:me:nickname-check:${fingerprint}`,
      CURRENT_USER_NICKNAME_CHECK_WINDOW_MS,
      CURRENT_USER_NICKNAME_CHECK_LIMIT,
      CURRENT_USER_NICKNAME_CHECK_WINDOW_MS,
      CURRENT_USER_NICKNAME_CHECK_THROTTLER,
    );

    return result.isBlocked ? Math.max(1, result.timeToBlockExpire) : null;
  }
}
