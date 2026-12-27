import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  retentionHoldListQuerySchema,
  retentionLookupRequestSchema,
  retentionRequestApproveRequestSchema,
  retentionRequestCreateSchema,
  retentionRequestListQuerySchema,
  retentionRequestRejectRequestSchema,
  retentionVaultObjectLookupRequestSchema,
  type RetentionHoldListQuery,
  type RetentionLookupRequest,
  type RetentionRequestApproveRequest,
  type RetentionRequestCreate,
  type RetentionRequestListQuery,
  type RetentionRequestRejectRequest,
  type RetentionVaultObjectLookupRequest,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { UuidParamPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { RetentionDisclosureService } from './retention-disclosure.service.js';
import { RetentionHoldsService } from './retention-holds.service.js';
import { RetentionLookupService } from './retention-lookup.service.js';
import { RetentionRequestsService } from './retention-requests.service.js';

const READ = 'admin:restricted:retained-vault-read';
const HOLD = 'admin:restricted:retention-hold';
const APPROVE = 'admin:retention:approve';

/**
 * Retained personal data routes (OA-R11). The reads of requests and holds show no retained data, so both sides read them
 * without a passkey; every other route asks for a re-authentication (OA-R4). A request about a hold also needs the hold
 * permission, which the service checks. Lookups take their input in the body, so no email is in a URL, and every
 * response is `no-store`.
 */
@Controller('retention')
export class RetentionController {
  constructor(
    @Inject(RetentionLookupService) private readonly lookups: RetentionLookupService,
    @Inject(RetentionRequestsService) private readonly requests: RetentionRequestsService,
    @Inject(RetentionDisclosureService) private readonly disclosures: RetentionDisclosureService,
    @Inject(RetentionHoldsService) private readonly holds: RetentionHoldsService,
  ) {}

  @Post('lookups/identities')
  @RequirePermission(READ, { reauthentication: true })
  @HttpCode(200)
  lookUpIdentities(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(retentionLookupRequestSchema)) body: RetentionLookupRequest,
    @RequestId() requestId: string,
  ) {
    return this.lookups.identities(session, body, requestId);
  }

  @Post('lookups/vault-objects')
  @RequirePermission(READ, { reauthentication: true })
  @HttpCode(200)
  lookUpVaultObjects(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(retentionVaultObjectLookupRequestSchema))
    body: RetentionVaultObjectLookupRequest,
    @RequestId() requestId: string,
  ) {
    return this.lookups.vaultObjects(session, body, requestId);
  }

  @Get('holds')
  @RequirePermission([HOLD, APPROVE])
  listHolds(@Query(new ZodPipe(retentionHoldListQuerySchema)) query: RetentionHoldListQuery) {
    return this.holds.list(query);
  }

  @Get('holds/:retentionCaseId')
  @RequirePermission([HOLD, APPROVE])
  hold(@Param('retentionCaseId', UuidParamPipe) retentionCaseId: string) {
    return this.holds.detail(retentionCaseId);
  }

  @Get('requests')
  @RequirePermission([READ, HOLD, APPROVE])
  listRequests(
    @Query(new ZodPipe(retentionRequestListQuerySchema)) query: RetentionRequestListQuery,
  ) {
    return this.requests.list(query);
  }

  @Post('requests')
  @RequirePermission(READ, { reauthentication: true })
  @HttpCode(200)
  createRequest(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(retentionRequestCreateSchema)) body: RetentionRequestCreate,
    @RequestId() requestId: string,
  ) {
    return this.requests.create(session, body, requestId);
  }

  @Get('requests/:requestId')
  @RequirePermission([READ, HOLD, APPROVE])
  request(@Param('requestId', UuidParamPipe) approvalRequestId: string) {
    return this.requests.detail(approvalRequestId);
  }

  @Post('requests/:requestId/approve')
  @RequirePermission(APPROVE, { reauthentication: true })
  @HttpCode(200)
  approve(
    @CurrentSession() session: AdminRequestSession,
    @Param('requestId', UuidParamPipe) approvalRequestId: string,
    @Body(new ZodPipe(retentionRequestApproveRequestSchema)) body: RetentionRequestApproveRequest,
    @RequestId() requestId: string,
  ) {
    return this.requests.approve(session, requestId, approvalRequestId, body);
  }

  @Post('requests/:requestId/reject')
  @RequirePermission(APPROVE, { reauthentication: true })
  @HttpCode(200)
  reject(
    @CurrentSession() session: AdminRequestSession,
    @Param('requestId', UuidParamPipe) approvalRequestId: string,
    @Body(new ZodPipe(retentionRequestRejectRequestSchema)) body: RetentionRequestRejectRequest,
    @RequestId() requestId: string,
  ) {
    return this.requests.reject(session, requestId, approvalRequestId, body);
  }

  @Post('requests/:requestId/cancel')
  @RequirePermission(READ, { reauthentication: true })
  @HttpCode(200)
  cancel(
    @CurrentSession() session: AdminRequestSession,
    @Param('requestId', UuidParamPipe) approvalRequestId: string,
    @RequestId() requestId: string,
  ) {
    return this.requests.cancel(session, requestId, approvalRequestId);
  }

  @Post('requests/:requestId/open')
  @RequirePermission(READ, { reauthentication: true })
  @HttpCode(200)
  open(
    @CurrentSession() session: AdminRequestSession,
    @Param('requestId', UuidParamPipe) approvalRequestId: string,
    @RequestId() requestId: string,
  ) {
    return this.disclosures.open(session, requestId, approvalRequestId);
  }
}
