import type { NotificationCreatedEvent } from '@repo/notifications-contract';

export const NOTIFICATION_REALTIME_PUBLISHER = Symbol('NOTIFICATION_REALTIME_PUBLISHER');

export type NotificationRealtimePublisherPort = {
  isBound(): boolean;
  publishNotificationCreated(input: {
    recipientUserId: string;
    event: NotificationCreatedEvent;
  }): void;
};
