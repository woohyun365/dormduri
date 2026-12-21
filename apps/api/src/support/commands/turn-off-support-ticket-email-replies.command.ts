import { Injectable } from '@nestjs/common';
import type { UpdateSupportTicketEmailReplyConsentResponse } from '@repo/shared/support';
import type { AuthenticatedUserContext } from '../../auth/application/auth-actor-context.types.js';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { supportErrors } from '../errors/support.errors.js';
import { toSupportTicketResponse } from '../presenters/support-ticket.presenter.js';
import { SupportTicketRepository } from '../repositories/support-ticket.repository.js';

@Injectable()
export class TurnOffSupportTicketEmailRepliesCommand {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: SupportTicketRepository,
  ) {}

  async execute(input: {
    authUser: AuthenticatedUserContext;
    ticketId: string;
  }): Promise<UpdateSupportTicketEmailReplyConsentResponse> {
    const ticket = await this.repository.turnOffOwnedEmailReplies({
      ticketId: input.ticketId,
      requesterUserId: input.authUser.id,
      now: await this.prisma.getDatabaseNow(),
    });
    if (!ticket) {
      throw supportErrors.ticketNotFound();
    }
    return { ticket: toSupportTicketResponse(ticket) };
  }
}
