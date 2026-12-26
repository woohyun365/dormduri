import { Injectable } from '@nestjs/common';
import {
  NOTIFICATION_REALTIME_EVENT_NAME,
  type NotificationCreatedEvent,
} from '@repo/notifications-contract';
import type { Namespace } from 'socket.io';
import { realtimeUserRoom } from '#platform/realtime/realtime.constants.js';
import type { NotificationRealtimePublisherPort } from '../application/ports/notification-realtime-publisher.port.js';

/** Sends notification events to the recipient's user room of the notification namespace. */
@Injectable()
export class NotificationRealtimePublisher implements NotificationRealtimePublisherPort {
  private server: Pick<Namespace, 'to'> | null = null;

  bindServer(server: Pick<Namespace, 'to'>) {
    this.server = server;
  }

  isBound() {
    return this.server !== null;
  }

  publishNotificationCreated(input: {
    recipientUserId: string;
    event: NotificationCreatedEvent;
  }): void {
    if (!this.server) {
      throw new Error('[NotificationRealtimePublisher] server is not bound');
    }

    this.server
      .to(realtimeUserRoom(input.recipientUserId))
      .emit(NOTIFICATION_REALTIME_EVENT_NAME, input.event);
  }
}
