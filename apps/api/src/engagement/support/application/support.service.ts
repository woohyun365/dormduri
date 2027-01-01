import { Injectable } from '@nestjs/common';
import type {
  AppendSupportTicketMessageRequest,
  CreateSupportTicketRequest,
  ListSupportFaqQuery,
  ListSupportTicketsQuery,
  UpdateSupportTicketEmailReplyConsentRequest,
} from '@repo/shared/support';
import type { AuthenticatedUserContext } from '#platform/security/access/auth-actor-context.types.js';
import { SupportFaqCache } from '../cache/support-faq.cache.js';
import { AppendSupportTicketMessageCommand } from '../commands/append-support-ticket-message.command.js';
import { CreateSupportTicketCommand } from '../commands/create-support-ticket.command.js';
import { HideSupportTicketsCommand } from '../commands/hide-support-tickets.command.js';
import { SetSupportTicketEmailRepliesCommand } from '../commands/set-support-ticket-email-replies.command.js';
import { SupportTicketDetailQuery } from '../queries/support-ticket-detail.query.js';
import { SupportTicketListQuery } from '../queries/support-ticket-list.query.js';

@Injectable()
export class SupportService {
  constructor(
    private readonly createTicketCommand: CreateSupportTicketCommand,
    private readonly appendMessageCommand: AppendSupportTicketMessageCommand,
    private readonly setEmailRepliesCommand: SetSupportTicketEmailRepliesCommand,
    private readonly hideTicketsCommand: HideSupportTicketsCommand,
    private readonly ticketListQuery: SupportTicketListQuery,
    private readonly ticketDetailQuery: SupportTicketDetailQuery,
    private readonly faqCache: SupportFaqCache,
  ) {}

  createTicket(authUser: AuthenticatedUserContext, request: CreateSupportTicketRequest) {
    return this.createTicketCommand.execute({ authUser, request });
  }

  listOwnTickets(authUser: AuthenticatedUserContext, query: ListSupportTicketsQuery) {
    return this.ticketListQuery.listOwn(authUser, query);
  }

  getOwnTicket(authUser: AuthenticatedUserContext, ticketId: string) {
    return this.ticketDetailQuery.getOwn(authUser, ticketId);
  }

  appendOwnMessage(
    authUser: AuthenticatedUserContext,
    ticketId: string,
    request: AppendSupportTicketMessageRequest,
  ) {
    return this.appendMessageCommand.execute({ authUser, ticketId, request });
  }

  hideOwnTickets(authUser: AuthenticatedUserContext, ticketIds: readonly string[]) {
    return this.hideTicketsCommand.execute({ authUser, ticketIds });
  }

  setOwnEmailReplies(
    authUser: AuthenticatedUserContext,
    ticketId: string,
    request: UpdateSupportTicketEmailReplyConsentRequest,
  ) {
    return this.setEmailRepliesCommand.execute({ authUser, ticketId, request });
  }

  listFaq(query: ListSupportFaqQuery) {
    return this.faqCache.list(query);
  }

  getFaq(articleId: string) {
    return this.faqCache.get(articleId);
  }
}
