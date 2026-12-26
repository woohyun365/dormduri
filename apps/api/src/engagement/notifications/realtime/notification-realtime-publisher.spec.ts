import { describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_REALTIME_EVENT_NAME,
  NOTIFICATION_REALTIME_NAMESPACE,
  type NotificationCreatedEvent,
} from '@repo/notifications-contract';
import { realtimeUserRoom } from '#platform/realtime/realtime.constants.js';
import {
  realtimeNamespaceAllowsSyntheticAccount,
  realtimeNamespaceOf,
} from '#platform/realtime/namespaces/realtime-namespace-registry.js';
import { NOTIFICATIONS_REALTIME_PROVIDERS } from '../composition/notifications.providers.js';
import { NotificationRealtimeGateway } from './notification-realtime.gateway.js';
import { NotificationRealtimePublisher } from './notification-realtime-publisher.js';

describe('NotificationRealtimePublisher', () => {
  const event: NotificationCreatedEvent = {
    schemaVersion: 2,
    eventId: 'event-1',
    eventType: 'notification.created',
    occurredAt: '2026-06-02T00:00:00.000Z',
    payload: {
      notification: {
        id: 'notification-1',
        kind: 'CHAT_THREAD_CREATED',
        target: { type: 'CHAT_THREAD', id: 'thread-1' },
        payload: { occurredAt: '2026-06-02T00:00:00.000Z' },
        sender: { type: 'USER', displayName: '보낸 회원' },
        subject: null,
        readAt: null,
        createdAt: '2026-06-02T00:00:00.000Z',
      },
    },
  };
  const input = { recipientUserId: 'user-b', event };

  it('gateway가 server를 결합하기 전에는 unbound이고 발행을 거부한다', () => {
    const publisher = new NotificationRealtimePublisher();

    expect(publisher.isBound()).toBe(false);
    expect(() => publisher.publishNotificationCreated(input)).toThrow('server is not bound');
  });

  it('gateway가 결합한 namespace의 수신자 user room으로만 알림 event를 보낸다', () => {
    const publisher = new NotificationRealtimePublisher();
    const emit = vi.fn();
    const to = vi.fn(() => ({ emit }));
    const gateway = new NotificationRealtimeGateway(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      publisher,
    );

    gateway.afterInit({ to } as never);
    expect(publisher.isBound()).toBe(true);
    publisher.publishNotificationCreated(input);

    expect(to.mock.calls).toEqual([[realtimeUserRoom('user-b')]]);
    expect(emit.mock.calls).toEqual([[NOTIFICATION_REALTIME_EVENT_NAME, input.event]]);
  });

  it('알림 namespace를 합성 계정 허용으로 등록한다', () => {
    expect(NOTIFICATIONS_REALTIME_PROVIDERS).toContain(NotificationRealtimeGateway);
    expect(realtimeNamespaceOf(NotificationRealtimeGateway)).toBe(NOTIFICATION_REALTIME_NAMESPACE);
    expect(realtimeNamespaceAllowsSyntheticAccount(NotificationRealtimeGateway)).toBe(true);
  });
});
