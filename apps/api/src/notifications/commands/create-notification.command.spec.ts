import { describe, expect, it, vi } from 'vitest';
import { notificationSourceEventKeys } from '@repo/notifications-data-access';
import { CreateNotificationCommand } from './create-notification.command.js';

// The rules of one write (notification, outbox row and signal in the caller's transaction, nothing for a duplicate
// event, a payload outside its kind refused) belong to writeNotification and its spec in
// packages/notifications/data-access. This adapter only passes the outbox channel of this database schema.
describe('CreateNotificationCommand', () => {
  it('이 schema의 대기열 channel로 library writer에 쓴다', async () => {
    const channelName = vi.fn((base: string) => `${base}_schema_a`);
    const tx = {
      userNotification: {
        createManyAndReturn: vi.fn().mockResolvedValue([{ id: 'notification-1' }]),
        findUnique: vi.fn(),
      },
      notificationOutboxEvent: { create: vi.fn().mockResolvedValue({ id: 'outbox-1' }) },
      $queryRawTyped: vi.fn().mockResolvedValue([]),
    };
    const occurredAt = new Date('2026-06-02T00:00:00.000Z');

    await expect(
      new CreateNotificationCommand({ channelName }).appendNotification(tx as never, {
        kind: 'REPORT_RECEIVED',
        recipientUserId: 'user-a',
        sender: { type: 'SYSTEM' },
        sourceEventKey: notificationSourceEventKeys.reportReceived('report-1'),
        targetId: 'report-1',
        payload: { status: 'RECEIVED', occurredAt: occurredAt.toISOString() },
        occurredAt,
      }),
    ).resolves.toEqual({ notificationId: 'notification-1', created: true });

    expect(channelName.mock.calls).toEqual([['notification_outbox']]);
    expect(tx.$queryRawTyped).toHaveBeenCalledTimes(1);
    const signal = tx.$queryRawTyped.mock.calls[0]?.[0] as { values: readonly unknown[] };
    expect(signal.values).toEqual(['notification_outbox_schema_a', 'wake']);
  });
});
