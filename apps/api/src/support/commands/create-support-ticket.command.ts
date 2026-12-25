import { Injectable } from '@nestjs/common';
import {
  isEnforcementAppealCategory,
  type CreateSupportTicketRequest,
  type CreateSupportTicketResponse,
} from '@repo/shared/support';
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
    assertCategoryOpenToActor(input.authUser, input.request);
    const now = await this.prisma.getDatabaseNow();
    const ticket = await this.prisma.runSerializableTransaction(async (tx) => {
      await this.assertWithinRateLimit({ tx, authUser: input.authUser, now });
      await this.assertReportResultAppealRelatedEntity({
        tx,
        authUser: input.authUser,
        request: input.request,
      });
      await this.assertFirstAppealOfOwnedMeasure({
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

  // A measure takes one appeal, and none when it came from the decision on another (IE-R9). The read and the INSERT meet
  // in the same Serializable transaction as the ticket limit above, so of two appeals sent at once one fails to
  // serialize, runs again and finds the other.
  private async assertFirstAppealOfOwnedMeasure(input: {
    tx: Prisma.TransactionClient;
    authUser: AuthenticatedUserContext;
    request: CreateSupportTicketRequest;
  }): Promise<void> {
    if (
      input.request.category !== 'APPEAL' ||
      !isEnforcementAppealCategory(input.request.appealCategory)
    ) {
      return;
    }

    if (!input.request.relatedEntityId) {
      throw supportErrors.relatedEnforcementNoticeRequired();
    }

    const measure = {
      client: input.tx,
      enforcementNoticeId: input.request.relatedEntityId,
      requesterUserId: input.authUser.id,
    };
    const notice = await this.repository.findOwnedEnforcementNotice(measure);
    if (!notice) {
      throw supportErrors.relatedEnforcementNoticeNotFound();
    }
    if (await this.repository.findEnforcementAppeal(measure)) {
      throw supportErrors.appealAlreadySubmitted();
    }
    if (
      await this.repository.isFromAppealDecision({
        client: input.tx,
        requesterUserId: input.authUser.id,
        operatorAuditEventId: notice.operatorAuditEventId,
      })
    ) {
      throw supportErrors.appealDecisionFinal();
    }
  }
}

/** While suspended or banned a member opens only appeals and privacy requests; tickets they have stay usable (SC-R7). */
function assertCategoryOpenToActor(
  authUser: AuthenticatedUserContext,
  request: CreateSupportTicketRequest,
): void {
  if (
    authUser.restriction &&
    request.category !== 'APPEAL' &&
    request.category !== 'PRIVACY_REQUEST'
  ) {
    throw supportErrors.ticketCategoryRestricted();
  }
}
