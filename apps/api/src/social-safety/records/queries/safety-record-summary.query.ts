import { Injectable } from '@nestjs/common';
import type { SafetyRecordSummary } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { EnforcementNoticeRepository } from '../../enforcements/repositories/enforcement-notice.repository.js';
import { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { ReportRepository } from '../../reports/repositories/report.repository.js';

type SeasonCount = { seasonId: string | null; count: number };

/** The member's ended reports and enforcement notices, counted per season (incident-enforcement.md). */
@Injectable()
export class SafetyRecordSummaryQuery {
  constructor(
    private readonly reports: ReportRepository,
    private readonly enforcements: EnforcementNoticeRepository,
    private readonly seasonQuery: RecordSeasonQuery,
  ) {}

  async getSummary(authUser: AuthenticatedUserContext): Promise<SafetyRecordSummary> {
    const [reports, enforcements] = await Promise.all([
      this.reports.countEndedBySeason(authUser.id),
      this.enforcements.countEndedBySeason(authUser.id),
    ]);
    const seasons = await this.seasonQuery.findByIds(distinctSeasonIds(reports, enforcements));
    const known = new Set(seasons.map(({ id }) => id));
    const outside = ({ seasonId }: SeasonCount) => seasonId === null || !known.has(seasonId);

    return {
      seasons: seasons.map(({ id, label }) => ({
        seasonId: id,
        seasonLabel: label,
        reportCount: sum(reports.filter(({ seasonId }) => seasonId === id)),
        enforcementCount: sum(enforcements.filter(({ seasonId }) => seasonId === id)),
      })),
      outsideSeason: {
        reportCount: sum(reports.filter(outside)),
        enforcementCount: sum(enforcements.filter(outside)),
      },
    };
  }
}

function distinctSeasonIds(...counts: ReadonlyArray<readonly SeasonCount[]>): string[] {
  const ids = counts.flat().flatMap(({ seasonId }) => (seasonId === null ? [] : [seasonId]));
  return [...new Set(ids)];
}

function sum(counts: readonly SeasonCount[]): number {
  return counts.reduce((total, { count }) => total + count, 0);
}
