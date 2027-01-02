import { Controller, Get } from '@nestjs/common';
import { RequireCapability } from '#platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { SafetyRecordSummaryQuery } from './queries/safety-record-summary.query.js';
import { SafetyRecordYearsQuery } from './queries/safety-record-years.query.js';

@Controller('api/records')
@RequireCapability()
export class SafetyRecordController {
  constructor(
    private readonly summaryQuery: SafetyRecordSummaryQuery,
    private readonly yearsQuery: SafetyRecordYearsQuery,
  ) {}

  @Get('summary')
  async getSummary(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.summaryQuery.getSummary(authUser);
  }

  @Get('years')
  async getYears(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.yearsQuery.getYears(authUser);
  }
}
