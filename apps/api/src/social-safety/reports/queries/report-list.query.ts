import { Injectable } from '@nestjs/common';
import type { ListReportsQuery, ReportListResponse } from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { ReportPresenter } from '../presenters/report.presenter.js';
import { ReportRepository } from '../repositories/report.repository.js';
import { decodeReportListCursor } from './report-list.cursor.js';

@Injectable()
export class ReportListQuery {
  constructor(
    private readonly repository: ReportRepository,
    private readonly presenter: ReportPresenter,
  ) {}

  async listOwn(
    authUser: AuthenticatedUserContext,
    query: ListReportsQuery,
  ): Promise<ReportListResponse> {
    const records = await this.repository.findForReporter({
      reporterUserId: authUser.id,
      cursor: decodeReportListCursor(query.cursor),
      limit: query.limit,
      progress: query.progress,
      seasonId: query.seasonId,
      seasonScope: query.seasonScope,
    });
    return this.presenter.toListResponse({ records, limit: query.limit });
  }
}
