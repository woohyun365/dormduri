import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import {
  backofficeNoticeDraftCreateRequestSchema,
  backofficeNoticeDraftUpdateRequestSchema,
  backofficeNoticeListQuerySchema,
  backofficeNoticePublishedUpdateRequestSchema,
  backofficeNoticePublishRequestSchema,
  backofficeNoticeRevisionRequestSchema,
  type BackofficeNoticeDraftCreateRequest,
  type BackofficeNoticeDraftUpdateRequest,
  type BackofficeNoticeListQuery,
  type BackofficeNoticePublishedUpdateRequest,
  type BackofficeNoticePublishRequest,
  type BackofficeNoticeRevisionRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { UuidParamPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { NoticesService } from './notices.service.js';

const READ = ['admin:notice:edit', 'admin:notice:publish'] as const;

/**
 * Backoffice notice routes (README §9). Drafts need `admin:notice:edit`; what members read needs
 * `admin:notice:publish` and a passkey re-authentication (OA-R4).
 */
@Controller('notices')
export class NoticesController {
  constructor(@Inject(NoticesService) private readonly notices: NoticesService) {}

  @Get()
  @RequirePermission([...READ])
  list(
    @Query(new ZodPipe(backofficeNoticeListQuerySchema))
    query: BackofficeNoticeListQuery,
  ) {
    return this.notices.list(query);
  }

  @Post()
  @RequirePermission('admin:notice:edit')
  @HttpCode(200)
  createDraft(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(backofficeNoticeDraftCreateRequestSchema))
    body: BackofficeNoticeDraftCreateRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.createDraft(session, body, requestId);
  }

  @Get(':noticeId')
  @RequirePermission([...READ])
  notice(@Param('noticeId', UuidParamPipe) noticeId: string) {
    return this.notices.detail(noticeId);
  }

  @Put(':noticeId')
  @RequirePermission('admin:notice:edit')
  updateDraft(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticeDraftUpdateRequestSchema))
    body: BackofficeNoticeDraftUpdateRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.updateDraft(session, noticeId, body, requestId);
  }

  @Post(':noticeId/discard')
  @RequirePermission('admin:notice:edit')
  @HttpCode(204)
  discardDraft(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticeRevisionRequestSchema)) body: BackofficeNoticeRevisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.discardDraft(session, noticeId, body, requestId);
  }

  @Post(':noticeId/publish')
  @RequirePermission('admin:notice:publish', { reauthentication: true })
  @HttpCode(200)
  publish(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticePublishRequestSchema)) body: BackofficeNoticePublishRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.publish(session, noticeId, body, requestId);
  }

  @Post(':noticeId/cancel-schedule')
  @RequirePermission('admin:notice:publish', { reauthentication: true })
  @HttpCode(200)
  cancelSchedule(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticeRevisionRequestSchema)) body: BackofficeNoticeRevisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.cancelSchedule(session, noticeId, body, requestId);
  }

  @Put(':noticeId/published')
  @RequirePermission('admin:notice:publish', { reauthentication: true })
  updatePublished(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticePublishedUpdateRequestSchema))
    body: BackofficeNoticePublishedUpdateRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.updatePublished(session, noticeId, body, requestId);
  }

  @Post(':noticeId/withdraw')
  @RequirePermission('admin:notice:publish', { reauthentication: true })
  @HttpCode(200)
  withdraw(
    @CurrentSession() session: AdminRequestSession,
    @Param('noticeId', UuidParamPipe) noticeId: string,
    @Body(new ZodPipe(backofficeNoticeRevisionRequestSchema)) body: BackofficeNoticeRevisionRequest,
    @RequestId() requestId: string,
  ) {
    return this.notices.withdraw(session, noticeId, body, requestId);
  }
}
