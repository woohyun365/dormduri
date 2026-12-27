import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  backofficeAppealDecisionRequestSchema,
  backofficeAppealQueueQuerySchema,
  backofficeMailedAppealRequestSchema,
  type BackofficeAppealDecisionRequest,
  type BackofficeAppealQueueQuery,
  type BackofficeMailedAppealRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { MemberServiceIdPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { AppealsService } from './appeals.service.js';

/** Appeals and their final decision (README §17). */
@Controller('appeals')
export class AppealsController {
  constructor(@Inject(AppealsService) private readonly appeals: AppealsService) {}

  @Get()
  @RequirePermission('admin:appeal:decide')
  queue(@Query(new ZodPipe(backofficeAppealQueueQuerySchema)) query: BackofficeAppealQueueQuery) {
    return this.appeals.queue(query);
  }

  /** An appeal the member sent by mail, written down for them. */
  @Post()
  @RequirePermission('admin:appeal:decide')
  @HttpCode(200)
  recordMailed(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(backofficeMailedAppealRequestSchema)) body: BackofficeMailedAppealRequest,
    @RequestId() requestId: string,
  ) {
    return this.appeals.recordMailed(session, body, requestId);
  }

  @Get(':ticketId')
  @RequirePermission('admin:appeal:decide')
  detail(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', MemberServiceIdPipe) ticketId: string,
    @RequestId() requestId: string,
  ) {
    return this.appeals.detail(session, ticketId, requestId);
  }

  /** The service asks for the re-authentication, which only a decision that changes the measure needs. */
  @Post(':ticketId/decision')
  @RequirePermission('admin:appeal:decide')
  @HttpCode(200)
  decide(
    @CurrentSession() session: AdminRequestSession,
    @Param('ticketId', MemberServiceIdPipe) ticketId: string,
    @Body(new ZodPipe(backofficeAppealDecisionRequestSchema)) body: BackofficeAppealDecisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.appeals.decide(session, ticketId, body, requestId);
  }
}
