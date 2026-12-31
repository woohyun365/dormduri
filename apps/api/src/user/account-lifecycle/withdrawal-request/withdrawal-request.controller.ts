import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  requestAccountWithdrawalSchema,
  type AccountWithdrawalCancelled,
  type AccountWithdrawalRequested,
  type RequestAccountWithdrawal,
} from '@repo/account-contract';
import { parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import {
  AllowRestrictedAccount,
  RequireCapability,
} from '#platform/security/access/auth-access.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { AUTH_CAPABILITIES } from '#platform/security/access/auth-capability.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import { WithdrawalRequestService } from './withdrawal-request.service.js';

// A suspended or banned member cannot delete the account (`me/delete`): the member asks here and an operator runs it
// (incident-enforcement.md IE-R8).
@Controller('api/users')
@RequireCapability()
export class WithdrawalRequestController {
  constructor(private readonly withdrawalRequests: WithdrawalRequestService) {}

  @Post('me/withdrawal-request')
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @AllowRestrictedAccount()
  requestWithdrawal(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) => parseRequestBody(requestAccountWithdrawalSchema, body)),
    )
    parsed: RequestAccountWithdrawal,
  ): Promise<AccountWithdrawalRequested> {
    return this.withdrawalRequests.request(authUser, parsed.password);
  }

  @Post('me/withdrawal-request/cancel')
  @HttpCode(200)
  @RequireCapability(AUTH_CAPABILITIES.USER_UPDATE_SELF)
  @AllowRestrictedAccount()
  cancelWithdrawalRequest(
    @CurrentUser() authUser: AuthenticatedUserContext,
  ): Promise<AccountWithdrawalCancelled> {
    return this.withdrawalRequests.cancel(authUser.id);
  }
}
