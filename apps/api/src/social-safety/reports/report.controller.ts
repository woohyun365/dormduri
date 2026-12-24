import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  createReportRequestSchema,
  listReportsQuerySchema,
  type ListReportsQuery,
  type CreateReportRequest,
} from '@repo/safety-contract';
import { RequireCapability } from '../../platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '../../platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import {
  parsePathParam,
  parseQueryObject,
  parseRequestBody,
} from '../../platform/http/zod-request.js';
import { ZodRequestPipe } from '../../platform/http/zod-request.pipe.js';
import { ReportIntakeService } from './application/report-intake.service.js';

const reportIdPathSchema = createReportRequestSchema.shape.targetId;

@Controller('api/reports')
@RequireCapability()
export class ReportController {
  constructor(private readonly reportIntakeService: ReportIntakeService) {}

  @Get()
  async listOwn(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listReportsQuerySchema, query, {
          code: 'INVALID_REPORT_LIST_QUERY',
          errorMessage: '신고 내역 요청이 올바르지 않습니다.',
        }),
      ),
    )
    parsed: ListReportsQuery,
  ) {
    return this.reportIntakeService.listOwn(authUser, parsed);
  }

  @Get(':reportId')
  async getOwn(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Param(
      'reportId',
      new ZodRequestPipe((reportId: unknown) =>
        parsePathParam(reportIdPathSchema, reportId, {
          code: 'INVALID_REPORT_ID',
          errorMessage: '신고 접수 ID가 올바르지 않습니다.',
          fieldName: 'reportId',
        }),
      ),
    )
    parsed: string,
  ) {
    return this.reportIntakeService.getOwn(authUser, parsed);
  }

  @Post()
  async create(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          createReportRequestSchema,
          body ?? {},
          '신고 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    parsed: CreateReportRequest,
  ) {
    return this.reportIntakeService.create(authUser, parsed);
  }
}
