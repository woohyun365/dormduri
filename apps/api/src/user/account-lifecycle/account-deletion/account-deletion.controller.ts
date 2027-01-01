import { Body, Controller, Get, Post } from '@nestjs/common';
import {
  requestAccountDeletionSchema,
  type AccountDeletionForm,
  type RequestAccountDeletion,
} from '@repo/account-contract';
import {
  AllowPendingReconsent,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import { AccountDeletionService } from './account-deletion.service.js';

// Account deletion routes on the current-user path. The other `api/users/me` routes are the profiles
// current-user controller.
@Controller('api/users')
@RequireCapability()
export class AccountDeletionController {
  constructor(private readonly accountDeletionService: AccountDeletionService) {}

  // A member who owes reconsent can still leave, so both routes let them through (authentication AU-R156).
  @Get('me/delete')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  @AllowPendingReconsent()
  readAccountDeletionForm(): Promise<AccountDeletionForm> {
    return this.accountDeletionService.readForm();
  }

  @Post('me/delete')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @AllowPendingReconsent()
  async requestAccountDeletion(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(requestAccountDeletionSchema, body)),
    )
    parsed: RequestAccountDeletion,
  ) {
    return this.accountDeletionService.requestAccountDeletion(authUser, parsed);
  }
}
