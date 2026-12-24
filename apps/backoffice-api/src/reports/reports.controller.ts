import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Post,
  Query,
  type PipeTransform,
} from '@nestjs/common';
import {
  backofficeReportDecisionRequestSchema,
  backofficeReportQueueQuerySchema,
  type BackofficeReportDecisionRequest,
  type BackofficeReportQueueQuery,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../access-control/route-access.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { ZodPipe } from '../platform/http/zod-pipe.js';
import { ReportsService } from './reports.service.js';

const MAX_REPORT_ID_LENGTH = 128;

/** Reports belong to the member service, whose ids are not all UUIDs. */
@Injectable()
class ReportIdPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    if (typeof value !== 'string' || value === '' || value.length > MAX_REPORT_ID_LENGTH) {
      throw new BackofficeApiError('not_found');
    }
    return value;
  }
}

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
    @Param('reportId', ReportIdPipe) reportId: string,
    @RequestId() requestId: string,
  ) {
    return this.reports.detail(session, reportId, requestId);
  }

  @Post(':reportId/review-start')
  @RequirePermission('admin:report:decide')
  @HttpCode(200)
  startReview(
    @CurrentSession() session: AdminRequestSession,
    @Param('reportId', ReportIdPipe) reportId: string,
    @RequestId() requestId: string,
  ) {
    return this.reports.startReview(session, reportId, requestId);
  }

  @Post(':reportId/decision')
  @RequirePermission('admin:report:decide')
  @HttpCode(200)
  decide(
    @CurrentSession() session: AdminRequestSession,
    @Param('reportId', ReportIdPipe) reportId: string,
    @Body(new ZodPipe(backofficeReportDecisionRequestSchema))
    body: BackofficeReportDecisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.reports.decide(session, reportId, body, requestId);
  }
}
