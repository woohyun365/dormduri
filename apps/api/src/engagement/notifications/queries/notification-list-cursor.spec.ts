import { describe, expect, it } from 'vitest';
import { signOpaqueHmacToken } from '#platform/security/opaque-hmac-token.js';
import { createNotificationListCursorOwner } from './notification-list-cursor.js';

describe('createNotificationListCursorOwner', () => {
  it('viewer scope와 TTL이 맞는 cursor만 boundary로 복원한다', () => {
    const owner = createNotificationListCursorOwner('secret');
    const now = new Date('2026-06-02T00:00:00.000Z');
    const cursor = owner.signCursor({
      viewerUserId: 'user-a',
      filter: 'ALL',
      after: {
        createdAt: new Date('2026-06-01T00:00:00.000Z'),
        notificationId: 'notification-1',
        asOf: new Date('2026-06-01T12:00:00.000Z'),
      },
      now,
    });

    expect(owner.verifyCursor({ cursor, viewerUserId: 'user-a', filter: 'ALL', now })).toEqual({
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
      notificationId: 'notification-1',
      asOf: new Date('2026-06-01T12:00:00.000Z'),
    });
    expect(() =>
      owner.verifyCursor({ cursor, viewerUserId: 'user-b', filter: 'ALL', now }),
    ).toThrow();
    expect(() =>
      owner.verifyCursor({
        cursor,
        viewerUserId: 'user-a',
        filter: 'ALL',
        now: new Date('2026-06-02T00:11:00.000Z'),
      }),
    ).toThrow();
    // A cursor of the full list does not continue the unread list.
    expect(() =>
      owner.verifyCursor({ cursor, viewerUserId: 'user-a', filter: 'UNREAD', now }),
    ).toThrow();
  });

  it('배포 전 API가 준 cursor는 그 cursor를 만든 때의 목록을 이어 읽는다', () => {
    const now = new Date('2026-06-02T00:00:00.000Z');
    const payload = (after: object) => ({
      v: 2,
      purpose: 'NOTIFICATION_LIST_CURSOR',
      viewerUserId: 'user-a',
      filter: 'ALL',
      after: { createdAt: '2026-06-01T00:00:00.000Z', notificationId: 'notification-1', ...after },
      issuedAt: now.getTime(),
      expiresAt: now.getTime() + 60_000,
    });
    const verify = (after: object) =>
      createNotificationListCursorOwner('secret').verifyCursor({
        cursor: signOpaqueHmacToken(payload(after), 'secret'),
        viewerUserId: 'user-a',
        filter: 'ALL',
        now,
      });

    expect(verify({}).asOf).toEqual(now);
    expect(() => verify({ asOf: 1 })).toThrow();
    expect(() => verify({ asOf: 'later' })).toThrow();
  });
});
