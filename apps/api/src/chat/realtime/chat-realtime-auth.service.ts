import { Injectable } from '@nestjs/common';
import type { RealtimeConnectionUser } from '#platform/realtime/connection/realtime-ticket-consumer.port.js';
import { ChatSubscriptionQueryService } from '../queries/chat-subscription-query.service.js';

/** Chat thread subscription admission; the connection ticket is consumed by the auth-bound platform port. */
@Injectable()
export class ChatRealtimeAuthService {
  constructor(private readonly subscriptionQueryService: ChatSubscriptionQueryService) {}

  async canSubscribeThread(authUser: RealtimeConnectionUser, threadId: string): Promise<boolean> {
    try {
      return await this.subscriptionQueryService.canSubscribeThreadForViewer(authUser.id, threadId);
    } catch {
      return false;
    }
  }
}
