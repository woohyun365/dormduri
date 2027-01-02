import { Body, Controller, Get, Patch } from '@nestjs/common';
import {
  correctProfileBasicsRequestSchema,
  type CorrectProfileBasicsRequest,
} from '@repo/account-contract';
import { parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { RequireCapability } from '#platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import { CurrentUserProfileBasicsService } from './current-user-profile-basics.service.js';

// The campus and the gender, which a member corrects only with a chance an operator opened. Apart from `GET api/users/me`:
// the Web of the release before refuses a member answer with a field it does not know.
@Controller('api/users')
@RequireCapability()
export class CurrentUserProfileBasicsController {
  constructor(private readonly profileBasics: CurrentUserProfileBasicsService) {}

  @Get('me/profile-basics')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  readProfileBasicsEditState(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.profileBasics.readEditState(authUser);
  }

  @Patch('me/profile-basics')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  correctProfileBasics(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(correctProfileBasicsRequestSchema, body),
      ),
    )
    correction: CorrectProfileBasicsRequest,
  ) {
    return this.profileBasics.correct(authUser, correction);
  }
}
