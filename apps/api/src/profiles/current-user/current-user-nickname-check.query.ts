import { Injectable } from '@nestjs/common';
import type { CurrentUserNicknameCheckResponse } from '@repo/account-contract';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { tooManyRequestsError } from '../../platform/http/api-error.js';
import {
  DisplayIdentityNicknamePolicyError,
  DisplayIdentityNicknamePolicyService,
} from '../identity/display/display-identity-nickname-policy.service.js';
import {
  assertDisplayIdentity,
  isSameNickname,
} from '../identity/display/display-identity.repository.js';
import { ReplacedNicknamePolicy } from '../identity/display/replaced-nickname.policy.js';
import { CurrentUserNicknameCheckAdmissionService } from './current-user-nickname-check-admission.service.js';

/**
 * Whether the signed-in member may take a nickname, judged as the save would judge it (format, the current nickname,
 * moderation, availability) without the season lock and the change cooldown, which the screen shows from the current
 * user instead. It saves and reserves nothing; the save transaction keeps the ownership check.
 */
@Injectable()
export class CurrentUserNicknameCheckQuery {
  constructor(
    private readonly prisma: PrismaService,
    private readonly nicknamePolicy: DisplayIdentityNicknamePolicyService,
    private readonly admission: CurrentUserNicknameCheckAdmissionService,
    private readonly replacedNickname: ReplacedNicknamePolicy,
  ) {}

  async execute(userId: string, nickname: string): Promise<CurrentUserNicknameCheckResponse> {
    const retryAfterSeconds = await this.admission.consume(userId);
    if (retryAfterSeconds) {
      throw tooManyRequestsError('TOO_MANY_REQUESTS', '닉네임 확인 요청이 잠시 제한됐어요.', {
        retryAfterSeconds,
      });
    }

    try {
      const parsed = this.nicknamePolicy.parse(nickname);
      const current = assertDisplayIdentity(
        await this.prisma.userDisplayIdentity.findUnique({ where: { userId } }),
      );
      if (isSameNickname(current, parsed)) {
        return { result: 'REJECTED', reason: 'SAME_AS_CURRENT' };
      }
      await this.nicknamePolicy.assertModerationAccepted(parsed);
      await this.replacedNickname.assertNotReplaced(this.prisma, userId, parsed);
      await this.nicknamePolicy.assertAvailable(parsed, { excludeUserId: userId });
      return { result: 'AVAILABLE' };
    } catch (error) {
      if (error instanceof DisplayIdentityNicknamePolicyError) {
        return { result: 'REJECTED', reason: error.reason };
      }
      throw error;
    }
  }
}
