import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Injectable,
  Param,
  Post,
  Put,
  Query,
  type PipeTransform,
} from '@nestjs/common';
import {
  backofficeFaqArticleCreateRequestSchema,
  backofficeFaqArticleListQuerySchema,
  backofficeFaqArticleUpdateRequestSchema,
  backofficeFaqPublicationRequestSchema,
  backofficeSupportInquiryStatsQuerySchema,
  type BackofficeFaqArticleCreateRequest,
  type BackofficeFaqArticleListQuery,
  type BackofficeFaqArticleUpdateRequest,
  type BackofficeFaqPublicationRequest,
  type BackofficeSupportInquiryStatsQuery,
} from '@repo/shared/backoffice';
import { RequirePermission } from '../platform/security/route-access.js';
import { BackofficeApiError } from '../platform/http/api-error.js';
import type { AdminRequestSession } from '../platform/http/request-context.js';
import { CurrentSession, RequestId } from '../platform/http/request-decorators.js';
import { ZodPipe } from '../platform/http/zod-pipe.js';
import { FaqService } from './faq.service.js';

const READ = ['admin:faq:edit', 'admin:faq:publish'] as const;

const ARTICLE_ID = /^[a-z0-9][a-z0-9-]{0,127}$/u;

/** The first articles came with word ids from a migration; new ones have UUIDs. */
@Injectable()
class FaqArticleIdPipe implements PipeTransform<unknown, string> {
  transform(value: unknown): string {
    if (typeof value !== 'string' || !ARTICLE_ID.test(value)) {
      throw new BackofficeApiError('not_found');
    }
    return value;
  }
}

/**
 * Backoffice FAQ routes (README §13). What members do not read yet needs `admin:faq:edit`; what they read, and
 * publishing it, needs `admin:faq:publish` and a passkey re-authentication (OA-R4).
 */
@Controller('faq')
export class FaqController {
  constructor(@Inject(FaqService) private readonly faq: FaqService) {}

  @Get('articles')
  @RequirePermission([...READ])
  list(
    @Query(new ZodPipe(backofficeFaqArticleListQuerySchema))
    query: BackofficeFaqArticleListQuery,
  ) {
    return this.faq.list(query);
  }

  @Post('articles')
  @RequirePermission('admin:faq:edit')
  @HttpCode(200)
  create(
    @CurrentSession() session: AdminRequestSession,
    @Body(new ZodPipe(backofficeFaqArticleCreateRequestSchema))
    body: BackofficeFaqArticleCreateRequest,
    @RequestId() requestId: string,
  ) {
    return this.faq.create(session, body, requestId);
  }

  @Get('articles/:articleId')
  @RequirePermission([...READ])
  article(@Param('articleId', FaqArticleIdPipe) articleId: string) {
    return this.faq.detail(articleId);
  }

  @Put('articles/:articleId')
  @RequirePermission('admin:faq:edit')
  updateDraft(
    @CurrentSession() session: AdminRequestSession,
    @Param('articleId', FaqArticleIdPipe) articleId: string,
    @Body(new ZodPipe(backofficeFaqArticleUpdateRequestSchema))
    body: BackofficeFaqArticleUpdateRequest,
    @RequestId() requestId: string,
  ) {
    return this.faq.updateDraft(session, articleId, body, requestId);
  }

  @Put('articles/:articleId/published')
  @RequirePermission('admin:faq:publish', { reauthentication: true })
  updatePublished(
    @CurrentSession() session: AdminRequestSession,
    @Param('articleId', FaqArticleIdPipe) articleId: string,
    @Body(new ZodPipe(backofficeFaqArticleUpdateRequestSchema))
    body: BackofficeFaqArticleUpdateRequest,
    @RequestId() requestId: string,
  ) {
    return this.faq.updatePublished(session, articleId, body, requestId);
  }

  @Post('articles/:articleId/publication')
  @RequirePermission('admin:faq:publish', { reauthentication: true })
  @HttpCode(200)
  setPublication(
    @CurrentSession() session: AdminRequestSession,
    @Param('articleId', FaqArticleIdPipe) articleId: string,
    @Body(new ZodPipe(backofficeFaqPublicationRequestSchema)) body: BackofficeFaqPublicationRequest,
    @RequestId() requestId: string,
  ) {
    return this.faq.setPublication(session, articleId, body, requestId);
  }

  @Get('inquiry-stats')
  @RequirePermission('admin:faq:edit')
  inquiryStats(
    @Query(new ZodPipe(backofficeSupportInquiryStatsQuerySchema))
    query: BackofficeSupportInquiryStatsQuery,
  ) {
    return this.faq.inquiryStats(query);
  }
}
