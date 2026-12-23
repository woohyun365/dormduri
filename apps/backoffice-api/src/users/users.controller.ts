import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  backofficeUserDetailQuerySchema,
  backofficeUserLookupRequestSchema,
  type BackofficeUserDetailQuery,
  type BackofficeUserLookupRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../access-control/route-access.js';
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
}
