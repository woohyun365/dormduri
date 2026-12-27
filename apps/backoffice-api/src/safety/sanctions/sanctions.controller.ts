import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  backofficeUserDetailQuerySchema,
  directSanctionRequestSchema,
  measureCloseRequestSchema,
  nicknameEnforceRequestSchema,
  restrictedWithdrawalRequestSchema,
  sanctionReplaceRequestSchema,
  type BackofficeUserDetailQuery,
  type DirectSanctionRequest,
  type MeasureCloseRequest,
  type NicknameEnforceRequest,
  type RestrictedWithdrawalRequest,
  type SanctionReplaceRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '#platform/security/route-access.js';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { CurrentSession, RequestId } from '#platform/http/request-decorators.js';
import { MemberServiceIdPipe, UuidParamPipe, ZodPipe } from '#platform/http/zod-pipe.js';
import { SanctionsService } from './sanctions.service.js';

/** Measures on members without a report decision (README §16). */
@Controller()
export class SanctionsController {
  constructor(@Inject(SanctionsService) private readonly sanctions: SanctionsService) {}

  @Get('users/:userId/sanctions')
  @RequirePermission('admin:user:read')
  memberMeasures(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Query(new ZodPipe(backofficeUserDetailQuerySchema)) query: BackofficeUserDetailQuery,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.memberMeasures(session, userId, query.purpose, requestId);
  }

  @Get('users/:userId/earlier-accounts')
  @RequirePermission('admin:user:read')
  earlierAccounts(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Query(new ZodPipe(backofficeUserDetailQuerySchema)) query: BackofficeUserDetailQuery,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.earlierAccounts(session, userId, query.purpose, requestId);
  }

  @Post('users/:userId/nickname/enforce')
  @RequirePermission('admin:user:nickname-enforce', { reauthentication: true })
  @HttpCode(200)
  enforceNickname(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(nicknameEnforceRequestSchema)) body: NicknameEnforceRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.enforceNickname(session, userId, body, requestId);
  }

  @Post('users/:userId/restricted-withdrawal')
  @RequirePermission('admin:sanction:decide', { reauthentication: true })
  @HttpCode(200)
  requestWithdrawal(
    @CurrentSession() session: AdminRequestSession,
    @Param('userId', UuidParamPipe) userId: string,
    @Body(new ZodPipe(restrictedWithdrawalRequestSchema)) body: RestrictedWithdrawalRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.requestWithdrawal(session, userId, body, requestId);
  }

  /** The service asks for the re-authentication, which only a suspension and a permanent ban need. */
  @Post('sanctions')
  @RequirePermission('admin:sanction:decide')
  @HttpCode(200)
  impose(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(directSanctionRequestSchema)) body: DirectSanctionRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.impose(session, body, requestId);
  }

  @Post('sanctions/:sanctionId/revoke')
  @RequirePermission('admin:sanction:decide', { reauthentication: true })
  @HttpCode(200)
  revoke(
    @CurrentSession() session: AdminRequestSession,
    @Param('sanctionId', MemberServiceIdPipe) sanctionId: string,
    @Body(new ZodPipe(measureCloseRequestSchema)) body: MeasureCloseRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.revoke(session, sanctionId, body, requestId);
  }

  @Post('sanctions/:sanctionId/replace')
  @RequirePermission('admin:sanction:decide', { reauthentication: true })
  @HttpCode(200)
  replace(
    @CurrentSession() session: AdminRequestSession,
    @Param('sanctionId', MemberServiceIdPipe) sanctionId: string,
    @Body(new ZodPipe(sanctionReplaceRequestSchema)) body: SanctionReplaceRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.replace(session, sanctionId, body, requestId);
  }

  @Post('content-measures/:measureId/restore')
  @RequirePermission('admin:sanction:decide')
  @HttpCode(200)
  restore(
    @CurrentSession() session: AdminRequestSession,
    @Param('measureId', MemberServiceIdPipe) measureId: string,
    @Body(new ZodPipe(measureCloseRequestSchema)) body: MeasureCloseRequest,
    @RequestId() requestId: string,
  ) {
    return this.sanctions.restore(session, measureId, body, requestId);
  }
}
