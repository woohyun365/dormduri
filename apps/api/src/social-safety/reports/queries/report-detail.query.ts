import { Injectable } from '@nestjs/common';
import type { ReportDetailResponse } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { MemberAppealQuery } from '../../queries/member-appeal.query.js';
import { RecordSeasonQuery } from '../../queries/record-season.query.js';
import { reportErrors } from '../errors/report.errors.js';
import { ReportPresenter } from '../presenters/report.presenter.js';
import { ReportRepository } from '../repositories/report.repository.js';
import { ReportTargetNameQuery } from './report-target-name.query.js';

@Injectable()
export class ReportDetailQuery {
  constructor(
    private readonly repository: ReportRepository,
    private readonly targetNameQuery: ReportTargetNameQuery,
    private readonly appealQuery: MemberAppealQuery,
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

    const [targetNames, seasons, appeal] = await Promise.all([
      this.targetNameQuery.findByReport([record]),
      this.seasonQuery.findByIds(record.seasonId ? [record.seasonId] : []),
      this.appealQuery.findLatestOwn({
        relatedEntityId: reportCaseId,
        appealCategories: ['REPORT_RESULT'],
        requesterUserId: authUser.id,
      }),
    ]);
    return this.presenter.toDetailResponse({
      record,
      targetName: targetNames.get(record.id),
      season: seasons[0] ?? null,
      appeal,
    });
  }
}
