import { Injectable } from '@nestjs/common';
import type {
  UpdateSupportTicketEmailReplyConsentRequest,
  UpdateSupportTicketEmailReplyConsentResponse,
} from '@repo/shared/support';
import type { AuthenticatedUserContext } from '../../platform/security/access/auth-actor-context.types.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { supportErrors } from '../errors/support.errors.js';
import { toSupportTicketResponse } from '../presenters/support-ticket.presenter.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

@Injectable()
export class SetSupportTicketEmailRepliesCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    ticketId: string;
    request: UpdateSupportTicketEmailReplyConsentRequest;
  }): Promise<UpdateSupportTicketEmailReplyConsentResponse> {
    const ticket = await this.repository.setOwnedEmailReplies({
      ticketId: input.ticketId,
      requesterUserId: input.authUser.id,
      emailReplyConsent: input.request.emailReplyConsent,
      now: await this.prisma.getDatabaseNow(),
    });
    if (!ticket) {
      throw supportErrors.ticketNotFound();
    }
    return { ticket: toSupportTicketResponse(ticket) };
  }
}
