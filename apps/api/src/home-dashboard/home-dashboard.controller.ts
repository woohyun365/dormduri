import { Controller, Get, Inject } from '@nestjs/common';
import {
  AllowSyntheticAccount,
  RequireCapability,
} from '../platform/security/access/auth-access.decorator.js';
import { AUTH_CAPABILITIES } from '../platform/security/access/auth-capability.js';
import { CurrentUser } from '../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../platform/security/access/auth-actor-context.types.js';
import { HOME_DASHBOARD_QUERY, type HomeDashboardQueryPort } from './home-dashboard.tokens.js';

@Controller('api/home')
@RequireCapability()
export class HomeDashboardController {
  constructor(
    @Inject(HOME_DASHBOARD_QUERY) private readonly homeDashboardQuery: HomeDashboardQueryPort,
  ) {}

  @Get('dashboard')
  @RequireCapability(AUTH_CAPABILITIES.USER_READ_SELF)
  @AllowSyntheticAccount()
  async getDashboard(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.homeDashboardQuery.execute(authUser);
  }
}
