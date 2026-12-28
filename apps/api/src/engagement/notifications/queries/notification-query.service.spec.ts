import { findNotificationLines } from '@repo/database/sql';
import { describe, expect, it, vi } from 'vitest';
import { createNotificationListCursorOwner } from './notification-list-cursor.js';
import { NotificationQueryService } from './notification-query.service.js';
import { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';

const now = new Date('2026-06-02T00:00:00.000Z');

function createPrismaMock() {
  return {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    $queryRawTyped: vi.fn().mockResolvedValue([]),
    userNotification: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };
}

function notificationRecord(id: string, createdAt = now) {
  return {
    id,
    recipientUserId: 'user-b',
    kind: 'CHAT_THREAD_CREATED' as const,
    actorType: 'USER' as const,
    targetType: 'CHAT_THREAD' as const,
    targetId: 'thread-1',
    payload: { occurredAt: now.toISOString() },
    readAt: null,
    createdAt,
    actor: { deletedAt: null, displayIdentity: { nickname: '보낸 회원' } },
  };
}

describe('NotificationQueryService', () => {
  it('listNotifications는 authenticated recipient scope와 limit+1 pagination을 사용한다', async () => {
    const prisma = createPrismaMock();
    const newest = notificationRecord('notification-2', new Date('2026-06-02T00:00:02.000Z'));
    const older = notificationRecord('notification-1', new Date('2026-06-02T00:00:01.000Z'));
    prisma.$queryRawTyped.mockResolvedValueOnce(
      [newest, older].map(({ id, createdAt, readAt }) => ({ id, createdAt, readAt, count: 1 })),
    );
    prisma.userNotification.findMany.mockResolvedValueOnce([newest]);
    const service = new NotificationQueryService(prisma as never, new NotificationSubjectReaders());

    const result = await service.listNotifications('user-b', { limit: 1, filter: 'ALL' });
    expect(result.items).toEqual([expect.objectContaining({ id: 'notification-2' })]);
    expect(result.pageInfo.hasNextPage).toBe(true);
    expect(typeof result.pageInfo.nextCursor).toBe('string');
    expect(prisma.$queryRawTyped).toHaveBeenCalledExactlyOnceWith(
      findNotificationLines('user-b', ['SUPPORT_TICKET', 'REPORT'], false, null, null, null, 2),
    );
  });

  it.each([
    ['읽은 때보다 뒤면 그 알림', '2026-06-02T00:00:02.000Z', '2026-06-02T00:00:02.000Z'],
    ['읽은 때보다 앞이면 읽은 때', '2026-06-01T23:59:59.000Z', now.toISOString()],
  ])(
    '첫 쪽의 가장 새 알림이 %s까지의 알림으로 다음 쪽의 줄을 센다',
    async (_what, newestAt, asOf) => {
      const prisma = createPrismaMock();
      const newest = notificationRecord('notification-2', new Date(newestAt));
      const older = notificationRecord('notification-1', new Date('2026-06-01T00:00:00.000Z'));
      prisma.$queryRawTyped.mockResolvedValueOnce(
        [newest, older].map(({ id, createdAt, readAt }) => ({ id, createdAt, readAt, count: 1 })),
      );
      prisma.userNotification.findMany.mockResolvedValueOnce([newest]);
      const service = new NotificationQueryService(
        prisma as never,
        new NotificationSubjectReaders(),
      );

      const { pageInfo } = await service.listNotifications('user-b', { limit: 1, filter: 'ALL' });
      const boundary = createNotificationListCursorOwner().verifyCursor({
        cursor: pageInfo.nextCursor ?? '',
        viewerUserId: 'user-b',
        filter: 'ALL',
        now,
      });
      expect(boundary.asOf.toISOString()).toBe(asOf);
    },
  );

  it('cursor viewer mismatch는 invalid cursor error로 거절한다', async () => {
    const prisma = createPrismaMock();
    const cursor = createNotificationListCursorOwner().signCursor({
      viewerUserId: 'user-a',
      filter: 'ALL',
      after: { createdAt: now, notificationId: 'notification-1', asOf: now },
      now,
    });
    const service = new NotificationQueryService(prisma as never, new NotificationSubjectReaders());

    await expect(
      service.listNotifications('user-b', { cursor, limit: 20, filter: 'ALL' }),
    ).rejects.toMatchObject({
      response: { code: 'NOTIFICATION_LIST_CURSOR_INVALID' },
    });
    expect(prisma.$queryRawTyped).not.toHaveBeenCalled();
  });

  it('markAllRead는 recipient unread 알림만 bounded update한다', async () => {
    const prisma = createPrismaMock();
    prisma.userNotification.updateMany.mockResolvedValueOnce({ count: 2 });
    const service = new NotificationQueryService(prisma as never, new NotificationSubjectReaders());

    await expect(service.markAllRead('user-b')).resolves.toEqual({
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
    prisma.userNotification.findMany.mockResolvedValueOnce([notificationRecord('notification-1')]);
    prisma.userNotification.findFirst.mockResolvedValueOnce({ id: 'notification-1', readAt: now });
    const service = new NotificationQueryService(prisma as never, new NotificationSubjectReaders());

    await expect(service.markRead('user-b', 'notification-1')).resolves.toEqual({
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
});
