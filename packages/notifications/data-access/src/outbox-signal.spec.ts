import { describe, expect, it } from 'vitest';
import { notificationOutboxChannel } from './outbox-signal.js';

describe('notificationOutboxChannel', () => {
  it('schema가 없거나 public이면 기본 이름을 쓴다', () => {
    expect(notificationOutboxChannel(null)).toBe('notification_outbox');
    expect(notificationOutboxChannel(undefined)).toBe('notification_outbox');
    expect(notificationOutboxChannel('public')).toBe('notification_outbox');
  });

  it('다른 schema는 서로 다른 이름을 쓴다', () => {
    const one = notificationOutboxChannel('it_suite_1');

    expect(one).toMatch(/^notification_outbox@[0-9a-f]{12}$/u);
    expect(notificationOutboxChannel('it_suite_2')).not.toBe(one);
  });
});
