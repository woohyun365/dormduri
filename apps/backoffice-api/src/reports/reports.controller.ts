import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  backofficeReportDecisionRequestSchema,
  backofficeReportQueueQuerySchema,
  type BackofficeReportDecisionRequest,
  type BackofficeReportQueueQuery,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { MemberServiceIdPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { ReportsService } from './reports.service.js';

/** Backoffice report routes (README §15). The service asks for the re-authentication, which only some decisions need. */
@Controller('reports')
export class ReportsController {
  constructor(@Inject(ReportsService) private readonly reports: ReportsService) {}

  @Get()
  @RequirePermission('admin:report:read')
  queue(
    @Query(new ZodPipe(backofficeReportQueueQuerySchema))
    query: BackofficeReportQueueQuery,
  ) {
    return this.reports.queue(query);
  }

  @Get(':reportId')
  @RequirePermission('admin:report:read')
  detail(
    @CurrentSession() session: AdminRequestSession,
    @Param('reportId', MemberServiceIdPipe) reportId: string,
    @RequestId() requestId: string,
  ) {
    return this.reports.detail(session, reportId, requestId);
  }

  @Post(':reportId/review-start')
  @RequirePermission('admin:report:decide')
  @HttpCode(200)
  startReview(
    @CurrentSession() session: AdminRequestSession,
    @Param('reportId', MemberServiceIdPipe) reportId: string,
    @RequestId() requestId: string,
  ) {
    return this.reports.startReview(session, reportId, requestId);
  }

  @Post(':reportId/decision')
  @RequirePermission('admin:report:decide')
  @HttpCode(200)
  decide(
    @CurrentSession() session: AdminRequestSession,
    @Param('reportId', MemberServiceIdPipe) reportId: string,
    @Body(new ZodPipe(backofficeReportDecisionRequestSchema))
    body: BackofficeReportDecisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.reports.decide(session, reportId, body, requestId);
  }
}
