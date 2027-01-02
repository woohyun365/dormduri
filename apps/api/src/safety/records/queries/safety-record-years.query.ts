import { Injectable } from '@nestjs/common';
import type { SafetyRecordYears } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { EnforcementNoticeRepository } from '../../enforcements/repositories/enforcement-notice.repository.js';
import { latestYearsFirst } from '../../queries/record-year.js';
import { ReportRepository } from '../../reports/repositories/report.repository.js';

/** The years in Korean time the member has a report or an enforcement notice of, which their lists can be read by. */
@Injectable()
export class SafetyRecordYearsQuery {
  constructor(
    private readonly reports: ReportRepository,
    private readonly enforcements: EnforcementNoticeRepository,
  ) {}

  async getYears(authUser: AuthenticatedUserContext): Promise<SafetyRecordYears> {
    return {
      years: latestYearsFirst(
        await Promise.all([
          this.reports.findYears(authUser.id),
          this.enforcements.findYears(authUser.id),
        ]),
      ),
    };
  }
}
