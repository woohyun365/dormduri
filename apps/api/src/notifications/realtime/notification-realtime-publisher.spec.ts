import { describe, expect, it, vi } from 'vitest';
import { realtimeUserRoom } from '../../realtime/realtime.constants.js';
import {
  realtimeNamespaceAllowsSyntheticAccount,
  realtimeNamespaceOf,
} from '../../realtime/namespaces/realtime-namespace-registry.js';
import { NOTIFICATIONS_REALTIME_PROVIDERS } from '../composition/notifications.providers.js';
import { NotificationRealtimeGateway } from './notification-realtime.gateway.js';
import { NotificationRealtimePublisher } from './notification-realtime-publisher.js';

describe('NotificationRealtimePublisher', () => {
  const input = { recipientUserId: 'user-b', event: { eventType: 'notification.created' } };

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
    expect(emit.mock.calls).toEqual([['notification.event', input.event]]);
  });

  it('알림 namespace를 합성 계정 허용으로 등록한다', () => {
    expect(NOTIFICATIONS_REALTIME_PROVIDERS).toContain(NotificationRealtimeGateway);
    expect(realtimeNamespaceOf(NotificationRealtimeGateway)).toBe('/notifications');
    expect(realtimeNamespaceAllowsSyntheticAccount(NotificationRealtimeGateway)).toBe(true);
  });
});
