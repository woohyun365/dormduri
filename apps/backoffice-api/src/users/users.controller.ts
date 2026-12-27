import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  backofficeAcademicGrantRequestSchema,
  backofficeCodeMailLookupRequestSchema,
  backofficeUserDetailQuerySchema,
  backofficeUserLookupRequestSchema,
  backofficeUserSessionEndRequestSchema,
  type BackofficeAcademicGrantRequest,
  type BackofficeCodeMailLookupRequest,
  type BackofficeUserDetailQuery,
  type BackofficeUserLookupRequest,
  type BackofficeUserSessionEndRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { UuidParamPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { UsersService } from './users.service.js';

/** Backoffice member routes (README §11). The search value comes in the body, so it is in no URL or access log. */
@Controller('users')
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Post('lookup')
  @RequirePermission('admin:user:read')
  @HttpCode(200)
  lookup(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(backofficeUserLookupRequestSchema)) body: BackofficeUserLookupRequest,
    @RequestId() requestId: string,
  ) {
    return this.users.lookup(session, body, requestId);
  }

  @Post('code-mail-lookup')
  @RequirePermission('admin:user:read')
  @HttpCode(200)
  codeMailLookup(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(backofficeCodeMailLookupRequestSchema)) body: BackofficeCodeMailLookupRequest,
    @RequestId() requestId: string,
  ) {
    return this.users.codeMailLookup(session, body, requestId);
  }

  @Get(':userId')
  @RequirePermission('admin:user:read')
  detail(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Query(new ZodPipe(backofficeUserDetailQuerySchema)) query: BackofficeUserDetailQuery,
    @RequestId() requestId: string,
  ) {
    return this.users.detail(session, userId, query.purpose, requestId);
  }

  @Post(':userId/sessions/end')
  @RequirePermission('admin:user:session-end')
  @HttpCode(200)
  endSessions(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(backofficeUserSessionEndRequestSchema)) body: BackofficeUserSessionEndRequest,
    @RequestId() requestId: string,
  ) {
    return this.users.endSessions(session, userId, body.reason, requestId);
  }

  @Post(':userId/academic-grants')
  @RequirePermission('admin:user:academic-grant', { reauthentication: true })
  @HttpCode(200)
  grantAcademicChange(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(backofficeAcademicGrantRequestSchema)) body: BackofficeAcademicGrantRequest,
    @RequestId() requestId: string,
  ) {
    return this.users.grantAcademicChange(session, userId, body, requestId);
  }
}
