import { Injectable } from '@nestjs/common';
import type {
  CreateReportRequest,
  CreateReportResponse,
  ListReportsQuery,
  ReportDetailResponse,
  ReportListResponse,
} from '@repo/safety-contract';
import type { AuthenticatedUserContext } from '../../../platform/security/access/auth-actor-context.types.js';
import { CreateReportCommand } from '../commands/create-report.command.js';
import { ReportDetailQuery } from '../queries/report-detail.query.js';
import { ReportListQuery } from '../queries/report-list.query.js';

@Injectable()
export class ReportIntakeService {
  constructor(
    private readonly createReportCommand: CreateReportCommand,
    private readonly reportListQuery: ReportListQuery,
    private readonly reportDetailQuery: ReportDetailQuery,
  ) {}

  create(
    authUser: AuthenticatedUserContext,
    request: CreateReportRequest,
  ): Promise<CreateReportResponse> {
    return this.createReportCommand.execute({ authUser, request });
  }

  listOwn(
    authUser: AuthenticatedUserContext,
    query: ListReportsQuery,
  ): Promise<ReportListResponse> {
    return this.reportListQuery.listOwn(authUser, query);
  }

  getOwn(authUser: AuthenticatedUserContext, reportId: string): Promise<ReportDetailResponse> {
    return this.reportDetailQuery.getOwn(authUser, reportId);
  }
}
