import { Injectable } from '@nestjs/common';
import type { CreateSupportTicketRequest, CreateSupportTicketResponse } from '@repo/shared/support';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import type { Prisma } from '@repo/database/client';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { SupportNotificationService } from '../notifications/support-notification.service.js';
import { supportErrors } from '../errors/support.errors.js';
import { toSupportTicketResponse } from '../presenters/support-ticket.presenter.js';
import {
  resolveSupportTicketRetryAt,
  SUPPORT_TICKET_RATE_LOOKBACK_MS,
  SUPPORT_TICKET_RATE_READ_LIMIT,
} from '../policies/support-ticket-rate-limit.policy.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

@Injectable()
export class CreateSupportTicketCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
    private readonly notificationService: SupportNotificationService,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    request: CreateSupportTicketRequest;
  }): Promise<CreateSupportTicketResponse> {
    const now = await this.prisma.getDatabaseNow();
    const ticket = await this.prisma.runSerializableTransaction(async (tx) => {
      await this.assertWithinRateLimit({ tx, authUser: input.authUser, now });
      await this.assertReportResultAppealRelatedEntity({
        tx,
        authUser: input.authUser,
        request: input.request,
      });
      await this.assertEnforcementAppealRelatedEntity({
        tx,
        authUser: input.authUser,
        request: input.request,
      });

      const { ticket } = await this.repository.createTicketWithMessage({
        client: tx,
        requesterUserId: input.authUser.id,
        category: input.request.category,
        subject: input.request.subject,
        body: input.request.body,
        relatedEntityId: input.request.relatedEntityId,
        appealCategory: input.request.appealCategory,
        emailReplyConsent: input.request.emailReplyConsent,
        sourceFaqArticleId: await this.resolveSourceFaqArticleId({ tx, request: input.request }),
        now,
      });

      await this.notificationService.appendTicketCreated({
        tx,
        requesterUserId: input.authUser.id,
        supportTicketId: ticket.id,
        category: ticket.category,
        occurredAt: now,
      });

      return ticket;
    });

    return { ticket: toSupportTicketResponse(ticket) };
  }

  // The count and the INSERT meet in one Serializable transaction: of two tickets the same member writes at once, one
  // fails to serialize, runs again and counts the other. A lock would not hold the limit, because the snapshot is taken
  // before the lock is granted.
  private async assertWithinRateLimit(input: {
    tx: Prisma.TransactionClient;
    authUser: AuthenticatedUserContext;
    now: Date;
  }): Promise<void> {
    const latestCreatedAts = await this.repository.listRecentTicketCreatedAts({
      client: input.tx,
      requesterUserId: input.authUser.id,
      since: new Date(input.now.getTime() - SUPPORT_TICKET_RATE_LOOKBACK_MS),
      limit: SUPPORT_TICKET_RATE_READ_LIMIT,
    });
    const retryAt = resolveSupportTicketRetryAt({ latestCreatedAts, now: input.now });
    if (retryAt) {
      throw supportErrors.ticketRateLimited({ retryAt, now: input.now });
    }
  }

  private async resolveSourceFaqArticleId(input: {
    tx: Prisma.TransactionClient;
    request: CreateSupportTicketRequest;
  }): Promise<string | null> {
    if (!input.request.sourceFaqArticleId) {
      return null;
    }
    const article = await this.repository.findPublishedFaqArticle({
      client: input.tx,
      articleId: input.request.sourceFaqArticleId,
    });
    return article?.id ?? null;
  }

  private async assertReportResultAppealRelatedEntity(input: {
    tx: Prisma.TransactionClient;
    authUser: AuthenticatedUserContext;
    request: CreateSupportTicketRequest;
  }): Promise<void> {
    if (input.request.category !== 'APPEAL' || input.request.appealCategory !== 'REPORT_RESULT') {
      return;
    }

    if (!input.request.relatedEntityId) {
      throw supportErrors.relatedReportRequired();
    }

    const report = await this.repository.findOwnedReportCase({
      client: input.tx,
      reportCaseId: input.request.relatedEntityId,
      requesterUserId: input.authUser.id,
    });
    if (!report) {
      throw supportErrors.relatedReportNotFound();
    }
  }

  private async assertEnforcementAppealRelatedEntity(input: {
    tx: Prisma.TransactionClient;
    authUser: AuthenticatedUserContext;
    request: CreateSupportTicketRequest;
  }): Promise<void> {
    if (
      input.request.category !== 'APPEAL' ||
      (input.request.appealCategory !== 'SANCTION' &&
        input.request.appealCategory !== 'TEMPORARY_RESTRICTION') ||
      !input.request.relatedEntityId
    ) {
      return;
    }

    const notice = await this.repository.findOwnedEnforcementNotice({
      client: input.tx,
      enforcementNoticeId: input.request.relatedEntityId,
      requesterUserId: input.authUser.id,
    });
    if (!notice) {
      throw supportErrors.relatedEnforcementNoticeNotFound();
    }
  }
}
