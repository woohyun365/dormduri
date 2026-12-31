import { describe, expect, it, vi } from 'vitest';
import { MarkNotificationsReadCommand } from './mark-notifications-read.command.js';

const now = new Date('2026-06-02T00:00:00.000Z');

function createPrismaMock() {
  return {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    userNotification: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };
}

describe('MarkNotificationsReadCommand', () => {
  it('markAllRead는 recipient unread 알림만 bounded update한다', async () => {
    const prisma = createPrismaMock();
    prisma.userNotification.updateMany.mockResolvedValueOnce({ count: 2 });
    const command = new MarkNotificationsReadCommand(prisma as never);

    await expect(command.markAllRead('user-b')).resolves.toEqual({
      updatedCount: 2,
      readAt: now.toISOString(),
    });
    expect(prisma.userNotification.updateMany).toHaveBeenCalledWith({
      where: { recipientUserId: 'user-b', readAt: null },
      data: { readAt: now },
    });
  });

  it('markRead는 recipient 소유 알림만 idempotent하게 읽음 처리한다', async () => {
    const prisma = createPrismaMock();
    prisma.userNotification.findMany.mockResolvedValueOnce([
      {
        id: 'notification-1',
        targetType: 'CHAT_THREAD',
        targetId: 'thread-1',
        createdAt: now,
      },
    ]);
    prisma.userNotification.findFirst.mockResolvedValueOnce({ id: 'notification-1', readAt: now });
    const command = new MarkNotificationsReadCommand(prisma as never);

    await expect(command.markRead('user-b', 'notification-1')).resolves.toEqual({
      id: 'notification-1',
      readAt: now.toISOString(),
    });
    expect(prisma.userNotification.updateMany).toHaveBeenCalledWith({
      where: { recipientUserId: 'user-b', readAt: null, OR: [{ id: 'notification-1' }] },
      data: { readAt: now },
    });
    expect(prisma.userNotification.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['notification-1'] }, recipientUserId: 'user-b' },
      }),
    );
  });

  it('줄로 모으는 대상은 그 알림까지만 읽고, 뒤에 온 알림은 남긴다', async () => {
    const prisma = createPrismaMock();
    prisma.userNotification.findMany.mockResolvedValueOnce([
      { id: 'notification-1', targetType: 'REPORT', targetId: 'report-1', createdAt: now },
    ]);
    const command = new MarkNotificationsReadCommand(prisma as never);

    await command.markManyRead('user-b', ['notification-1']);

    expect(prisma.userNotification.updateMany).toHaveBeenCalledWith({
      where: {
        recipientUserId: 'user-b',
        readAt: null,
        OR: [
          {
            targetType: 'REPORT',
            targetId: 'report-1',
            OR: [{ createdAt: { lt: now } }, { createdAt: now, id: { lte: 'notification-1' } }],
          },
        ],
      },
      data: { readAt: now },
    });
  });
});
