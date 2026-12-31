import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import {
  createPromotionLinkRequestSchema,
  type CreatePromotionLinkRequest,
} from '@repo/product-metrics-contract';
import type { AdminRequestSession } from '#platform/http/request-context.js';
import { CurrentSession, RequestId } from '#platform/http/request-decorators.js';
import { UuidParamPipe, ZodPipe } from '#platform/http/zod-pipe.js';
import { RequirePermission } from '#platform/security/route-access.js';
import { PromotionLinksService } from './promotion-links.service.js';

/** The links an operator hands out, and what came in through them (README §19). */
@Controller('promotion-links')
export class PromotionLinksController {
  constructor(@Inject(PromotionLinksService) private readonly links: PromotionLinksService) {}

  @Get()
  @RequirePermission('admin:metrics:read')
  list() {
    return this.links.list();
  }

  @Post()
  @RequirePermission('admin:promotion-link:write')
  @HttpCode(200)
  create(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(createPromotionLinkRequestSchema)) body: CreatePromotionLinkRequest,
    @RequestId() requestId: string,
  ) {
    return this.links.create({ session, requestId }, body);
  }

  @Post(':linkId/end')
  @RequirePermission('admin:promotion-link:write')
  @HttpCode(200)
  end(
    @CurrentSession() session: AdminRequestSession,
    @Param('linkId', UuidParamPipe) linkId: string,
    @RequestId() requestId: string,
  ) {
    return this.links.end({ session, requestId }, linkId);
  }
}
