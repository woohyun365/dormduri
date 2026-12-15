import { Injectable } from '@nestjs/common';
import type {
  RealtimeConnectionUser,
  RealtimeTicketConsumerPort,
} from '../../realtime/connection/realtime-ticket-consumer.port.js';
import { ChatSubscriptionQueryService } from '../queries/chat-subscription-query.service.js';
import { ChatRealtimeTicketService } from './chat-realtime-ticket.service.js';

@Injectable()
/** Binds the platform ticket consumer port to the current chat ticket service (RT2 moves it to auth). */
export class ChatRealtimeAuthService implements RealtimeTicketConsumerPort {
  constructor(
    private readonly ticketService: ChatRealtimeTicketService,
    private readonly subscriptionQueryService: ChatSubscriptionQueryService,
  ) {}

  consumeTicket(ticket: string | null | undefined) {
    return this.ticketService.consumeTicket(ticket);
  }

  async canSubscribeThread(authUser: RealtimeConnectionUser, threadId: string): Promise<boolean> {
    try {
      return await this.subscriptionQueryService.canSubscribeThreadForViewer(authUser.id, threadId);
    } catch {
      return false;
    }
  }
}
