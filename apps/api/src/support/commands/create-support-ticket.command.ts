import { Injectable } from '@nestjs/common';
import type { CreateSupportTicketResponse } from '@repo/shared/support';
import type { AuthenticatedUserContext } from '../../auth/application/auth-actor-context.types.js';
import type { Prisma } from '@repo/database/client';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { SupportNotificationService } from '../notifications/support-notification.service.js';
import { supportErrors } from '../errors/support.errors.js';
import { toSupportTicketResponse } from '../presenters/support-ticket.presenter.js';
import type { StoredCreateSupportTicketRequest } from '../policies/support-request-storage.policy.js';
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
    request: StoredCreateSupportTicketRequest;
  }): Promise<CreateSupportTicketResponse> {
    const now = await this.prisma.getDatabaseNow();
    const ticket = await this.prisma.runSerializableTransaction(async (tx) => {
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

  private async assertReportResultAppealRelatedEntity(input: {
    tx: Prisma.TransactionClient;
    authUser: AuthenticatedUserContext;
    request: StoredCreateSupportTicketRequest;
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
    request: StoredCreateSupportTicketRequest;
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
