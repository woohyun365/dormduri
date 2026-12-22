import { Injectable } from '@nestjs/common';
import type { ReportDetailResponse } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../auth/application/auth-actor-context.types.js';
import { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { reportErrors } from '../errors/report.errors.js';
import { ReportPresenter } from '../presenters/report.presenter.js';
import { ReportAppealRepository } from '../repositories/report-appeal.repository.js';
import { ReportRepository } from '../repositories/report.repository.js';

@Injectable()
export class ReportDetailQuery {
  constructor(
    private readonly repository: ReportRepository,
    private readonly appealRepository: ReportAppealRepository,
    private readonly seasonQuery: RecordSeasonQuery,
    private readonly presenter: ReportPresenter,
  ) {}

  async getOwn(
    authUser: AuthenticatedUserContext,
    reportCaseId: string,
  ): Promise<ReportDetailResponse> {
    const record = await this.repository.findOwnDetail({
      reportCaseId,
      reporterUserId: authUser.id,
    });
    if (!record) {
      throw reportErrors.reportNotFound();
    }

    const [seasons, appeal] = await Promise.all([
      this.seasonQuery.findByIds(record.seasonId ? [record.seasonId] : []),
      this.appealRepository.findLatestOwn({ reportCaseId, requesterUserId: authUser.id }),
    ]);
    return this.presenter.toDetailResponse({ record, season: seasons[0] ?? null, appeal });
  }
}
