import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query } from '@nestjs/common';
import {
  moderationTermCreateRequestSchema,
  moderationTermListQuerySchema,
  moderationTermUpdateRequestSchema,
  nicknameReviewDismissRequestSchema,
  nicknameReviewListQuerySchema,
  type ModerationTermCreateRequest,
  type ModerationTermListQuery,
  type ModerationTermUpdateRequest,
  type NicknameReviewDismissRequest,
  type NicknameReviewListQuery,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { UuidParamPipe, ZodPipe } from '../platform/http/zod-pipe.js';
import { ModerationTermsService } from './moderation-terms.service.js';
import { NicknameReviewsService } from './nickname-reviews.service.js';

/**
 * Backoffice moderation routes (README §14). Changing the word list changes what every member may write, so it needs a
 * passkey re-authentication (OA-R4).
 */
@Controller('moderation')
export class ModerationController {
  constructor(
    @Inject(ModerationTermsService) private readonly terms: ModerationTermsService,
    @Inject(NicknameReviewsService) private readonly reviews: NicknameReviewsService,
  ) {}

  @Get('terms')
  @RequirePermission('admin:moderation:term-write')
  listTerms(@Query(new ZodPipe(moderationTermListQuerySchema)) query: ModerationTermListQuery) {
    return this.terms.list(query);
  }

  @Post('terms')
  @RequirePermission('admin:moderation:term-write', { reauthentication: true })
  @HttpCode(200)
  createTerm(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(moderationTermCreateRequestSchema)) body: ModerationTermCreateRequest,
    @RequestId() requestId: string,
  ) {
    return this.terms.create(session, body, requestId);
  }

  @Put('terms/:termId')
  @RequirePermission('admin:moderation:term-write', { reauthentication: true })
  updateTerm(
    @CurrentSession() session: AdminRequestSession,
    @Param('termId', UuidParamPipe) termId: string,
    @Body(new ZodPipe(moderationTermUpdateRequestSchema)) body: ModerationTermUpdateRequest,
    @RequestId() requestId: string,
  ) {
    return this.terms.update(session, termId, body, requestId);
  }

  @Get('nickname-reviews')
  @RequirePermission('admin:moderation:nickname-review')
  listReviews(@Query(new ZodPipe(nicknameReviewListQuerySchema)) query: NicknameReviewListQuery) {
    return this.reviews.list(query);
  }

  @Post('nickname-reviews/recheck')
  @RequirePermission('admin:moderation:nickname-review')
  @HttpCode(200)
  recheck(@CurrentSession() session: AdminRequestSession, @RequestId() requestId: string) {
    return this.reviews.recheck(session, requestId);
  }

  @Post('nickname-reviews/:itemId/dismiss')
  @RequirePermission('admin:moderation:nickname-review')
  @HttpCode(200)
  dismiss(
    @CurrentSession() session: AdminRequestSession,
    @Param('itemId', UuidParamPipe) itemId: string,
    @Body(new ZodPipe(nicknameReviewDismissRequestSchema)) body: NicknameReviewDismissRequest,
    @RequestId() requestId: string,
  ) {
    return this.reviews.dismiss(session, itemId, body, requestId);
  }
}
