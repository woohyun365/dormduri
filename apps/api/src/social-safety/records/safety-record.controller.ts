import { Controller, Get } from '@nestjs/common';
import { RequireCapability } from '../../auth/access/auth-access.decorator.js';
import { CurrentUser } from '../../auth/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../auth/application/auth-actor-context.types.js';
import { SafetyRecordSummaryQuery } from './queries/safety-record-summary.query.js';

@Controller('api/records')
@RequireCapability()
export class SafetyRecordController {
  constructor(private readonly summaryQuery: SafetyRecordSummaryQuery) {}

  @Get('summary')
  async getSummary(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.summaryQuery.getSummary(authUser);
  }
}
