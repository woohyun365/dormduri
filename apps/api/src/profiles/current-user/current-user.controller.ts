import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  dismissCurrentUserOnboardingNoticeRequestSchema,
  type DismissCurrentUserOnboardingNoticeRequest,
} from '@repo/shared/current-user';
import {
  updateCurrentUserRequestSchema,
  type UpdateCurrentUserRequest,
} from '@repo/account-contract';
import {
  AllowSyntheticAccount,
  RequireCapability,
} from '../../platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '../../platform/security/access/auth-capability.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { parseRequestBody } from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { CurrentUserService } from './current-user.service.js';

// Current-user screen routes. `POST api/users/me/delete` is the account-lifecycle deletion controller.
@Controller('api/users')
@RequireCapability()
export class CurrentUserController {
  constructor(private readonly currentUserService: CurrentUserService) {}

  @Get('me')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  @AllowSyntheticAccount()
  async getCurrentUser(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.currentUserService.getCurrentUser(authUser);
  }

  @Patch('me')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  async updateCurrentUser(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(updateCurrentUserRequestSchema, body)),
    )
    parsed: UpdateCurrentUserRequest,
  ) {
    return this.currentUserService.updateCurrentUser(authUser, parsed);
  }

  @Patch('me/onboarding')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @AllowSyntheticAccount()
  async dismissCurrentUserOnboardingNotice(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(dismissCurrentUserOnboardingNoticeRequestSchema, body),
      ),
    )
    parsed: DismissCurrentUserOnboardingNoticeRequest,
  ) {
    return this.currentUserService.dismissCurrentUserOnboardingNotice(authUser, parsed);
  }
}
