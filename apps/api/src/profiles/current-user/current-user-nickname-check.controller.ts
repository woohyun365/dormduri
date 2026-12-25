import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  currentUserNicknameCheckRequestSchema,
  type CurrentUserNicknameCheckRequest,
} from '@repo/account-contract';
import { RequireCapability } from '../../platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '../../platform/security/access/auth-capability.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { parseRequestBody } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { CurrentUserNicknameCheckQuery } from './current-user-nickname-check.query.js';

// The settings screen's nickname check before a save. No synthetic account or reconsent allowance: both guards refuse
// first (account AC-R19, authentication AU-R156).
@Controller('api/users')
@RequireCapability()
export class CurrentUserNicknameCheckController {
  constructor(private readonly nicknameCheck: CurrentUserNicknameCheckQuery) {}

  @Post('me/nickname/check')
  @HttpCode(200)
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  async checkCurrentUserNickname(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(currentUserNicknameCheckRequestSchema, body),
      ),
    )
    parsed: CurrentUserNicknameCheckRequest,
  ) {
    return this.nicknameCheck.execute(authUser.id, parsed.nickname);
  }
}
