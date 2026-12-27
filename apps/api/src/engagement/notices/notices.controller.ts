import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  createGlobalNoticeDismissalRequestSchema,
  globalNoticeIdSchema,
  listGlobalNoticesQuerySchema,
  type CreateGlobalNoticeDismissalRequest,
  type ListGlobalNoticesQuery,
} from '@repo/shared/notices';
import { Public, RequireCapability } from '#platform/security/access/auth-access.decorator.js';
import { CurrentUser } from '#platform/security/access/authenticated-user.decorator.js';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { parsePathParam, parseQueryObject, parseRequestBody } from '#platform/http/zod-request.js';
import { ZodRequestPipe } from '#platform/http/zod-request.pipe.js';
import { NoticesService } from './application/notices.service.js';

@Controller('api/notices')
export class NoticesController {
  constructor(private readonly noticesService: NoticesService) {}

  @Public()
  @Get()
  listGlobalNotices(
    @Query(
      new ZodRequestPipe((query: unknown) =>
        parseQueryObject(listGlobalNoticesQuerySchema, query, {
          code: 'INVALID_GLOBAL_NOTICE_QUERY',
          errorMessage: '공지사항 목록 요청이 올바르지 않습니다.',
        }),
      ),
    )
    parsed: ListGlobalNoticesQuery,
  ) {
    return this.noticesService.listGlobalNotices(parsed);
  }

  // The fixed paths come before `:noticeId`, which would take them as an id.
  // Every screen reads the banner without a session, so members on one network share its limit.
  @Public()
  @Get('banner')
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  getGlobalNoticeBanner() {
    return this.noticesService.getGlobalNoticeBanner();
  }

  @RequireCapability()
  @Get('dismissals')
  listGlobalNoticeDismissals(@CurrentUser() authUser: AuthenticatedUserContext) {
    return this.noticesService.listGlobalNoticeDismissals(authUser.id);
  }

  @RequireCapability()
  @Post('dismissals')
  @HttpCode(204)
  dismissGlobalNotice(
    @CurrentUser() authUser: AuthenticatedUserContext,
    @Body(
      new ZodRequestPipe((body: unknown) =>
        parseRequestBody(
          createGlobalNoticeDismissalRequestSchema,
          body ?? {},
          '공지 닫기 요청 본문이 올바르지 않습니다.',
        ),
      ),
    )
    body: CreateGlobalNoticeDismissalRequest,
  ) {
    return this.noticesService.dismissGlobalNotice(authUser.id, body.noticeId);
  }

  // The notice window reads the texts of its notices right after the banner, so this shares the banner's reason and limit.
  @Public()
  @Get(':noticeId')
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  getGlobalNotice(
    @Param(
      'noticeId',
      new ZodRequestPipe((noticeId: unknown) =>
        parsePathParam(globalNoticeIdSchema, noticeId, {
          code: 'INVALID_GLOBAL_NOTICE_ID',
          errorMessage: '공지사항 식별자가 올바르지 않습니다.',
          fieldName: 'noticeId',
        }),
      ),
    )
    parsed: string,
  ) {
    return this.noticesService.getGlobalNotice(parsed);
  }
}
