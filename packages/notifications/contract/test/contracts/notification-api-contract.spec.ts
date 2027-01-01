import { describe, expect, it } from 'vitest';
import {
  hideNotificationsRequestSchema,
  hideNotificationsResponseSchema,
  NOTIFICATION_REALTIME_EVENT_NAME,
  NOTIFICATION_REALTIME_NAMESPACE,
  listNotificationsQuerySchema,
  markNotificationReadResponseSchema,
  markNotificationsReadRequestSchema,
  markNotificationsReadResponseSchema,
  receivedHideNotificationsResponseSchema,
  markNotificationTargetReadRequestSchema,
  notificationCreatedEventSchema,
  notificationListResponseSchema,
  notificationUnreadCountResponseSchema,
} from '@repo/notifications-contract';
import { occurredAt, sentLines, sentList, sentSamples } from './notification-samples.js';

const ids = (count: number) => Array.from({ length: count }, (_, index) => `notification-${index}`);

describe('알림 목록 query', () => {
  it('기본값은 전체 20개이고 한 번 읽은 query를 다시 읽어도 같다', () => {
    expect(listNotificationsQuerySchema.parse({})).toEqual({ limit: 20, filter: 'ALL' });
    const unread = listNotificationsQuerySchema.parse({
      limit: '50',
      cursor: 'cursor-1',
      filter: 'UNREAD',
    });
    expect(unread).toEqual({ limit: 50, cursor: 'cursor-1', filter: 'UNREAD' });
    expect(listNotificationsQuerySchema.parse(unread)).toEqual(unread);
  });

  it('범위 밖 limit, 긴 cursor, 모르는 거름과 칸은 거절한다', () => {
    expect(listNotificationsQuerySchema.safeParse({ cursor: 'c'.repeat(512) }).success).toBe(true);
    for (const query of [
      { limit: 0 },
      { limit: 51 },
      { limit: '1.5' },
      { limit: 'many' },
      { cursor: '' },
      { cursor: 'c'.repeat(513) },
      { filter: 'READ' },
      { filter: 'unread' },
      { userId: 'user-1' },
    ]) {
      expect([query, listNotificationsQuerySchema.safeParse(query).success]).toEqual([
        query,
        false,
      ]);
    }
  });
});

describe('여러 알림 읽음 요청', () => {
  const accepts = (notificationIds: unknown) =>
    markNotificationsReadRequestSchema.safeParse({ notificationIds }).success;

  it('서로 다른 id 1개에서 50개까지 받는다', () => {
    expect(accepts(ids(1))).toBe(true);
    expect(accepts(ids(50))).toBe(true);
  });

  it('0개·51개·겹친 id·빈 id를 거절한다', () => {
    expect(accepts([])).toBe(false);
    expect(accepts(ids(51))).toBe(false);
    expect(accepts(['notification-1', 'notification-1'])).toBe(false);
    expect(accepts(['notification-1', ' notification-1 '])).toBe(false);
    expect(accepts(['notification-1', ''])).toBe(false);
    expect(accepts(undefined)).toBe(false);
  });

  it('받는 사람을 요청으로 정할 수 없다', () => {
    expect(
      markNotificationsReadRequestSchema.safeParse({
        notificationIds: ids(1),
        recipientUserId: 'user-1',
      }).success,
    ).toBe(false);
  });
});

describe('알림 지우기 요청과 응답', () => {
  const accepts = (notificationIds: unknown) =>
    hideNotificationsRequestSchema.safeParse({ notificationIds }).success;

  it('서로 다른 id 1개에서 50개까지 받고 나머지는 거절한다', () => {
    expect(accepts(ids(1))).toBe(true);
    expect(accepts(ids(50))).toBe(true);
    for (const refused of [[], ids(51), ['notification-1', ' notification-1 '], [''], undefined]) {
      expect([refused, accepts(refused)]).toEqual([refused, false]);
    }
    expect(
      hideNotificationsRequestSchema.safeParse({ notificationIds: ids(1), userId: 'user-1' })
        .success,
    ).toBe(false);
  });

  it('지운 알림의 수만 내보내고, 받는 쪽은 모르는 칸을 버린다', () => {
    expect(hideNotificationsResponseSchema.parse({ hiddenCount: 2 })).toEqual({ hiddenCount: 2 });
    expect(hideNotificationsResponseSchema.safeParse({ hiddenCount: 2, ids: [] }).success).toBe(
      false,
    );
    expect(receivedHideNotificationsResponseSchema.parse({ hiddenCount: 2, later: true })).toEqual({
      hiddenCount: 2,
    });
  });
});

describe('대상 읽음 요청', () => {
  const request = { target: { type: 'REPORT', id: 'report-1' }, through: occurredAt };
  const accepts = (body: unknown) =>
    markNotificationTargetReadRequestSchema.safeParse(body).success;

  it('이동 대상 하나와 본 때를 받는다', () => {
    expect(markNotificationTargetReadRequestSchema.parse(request)).toEqual(request);
  });

  it('모르는 대상 종류, 빈 id, 때가 없는 요청과 받는 사람을 정한 요청은 거절한다', () => {
    expect(accepts({ ...request, target: { type: 'NOTICE', id: 'notice-1' } })).toBe(false);
    expect(accepts({ ...request, target: { type: 'REPORT', id: '' } })).toBe(false);
    expect(accepts({ target: request.target })).toBe(false);
    expect(accepts({ ...request, through: '어제' })).toBe(false);
    expect(accepts({ ...request, recipientUserId: 'user-1' })).toBe(false);
  });
});

describe('알림 응답', () => {
  it('목록은 알림과 다음 cursor를 담고 다른 칸은 거절한다', () => {
    const list = { items: sentLines, pageInfo: { hasNextPage: false, nextCursor: null } };
    expect(notificationListResponseSchema.parse(list)).toEqual(list);
    expect(notificationListResponseSchema.safeParse({ ...list, userId: 'user-1' }).success).toBe(
      false,
    );
    expect(
      notificationListResponseSchema.safeParse({
        ...list,
        pageInfo: { hasNextPage: true, nextCursor: 'c'.repeat(513) },
      }).success,
    ).toBe(false);
  });

  it('목록 항목은 줄 정보가 있어야 하고 줄에는 몇 번인지와 신고 이름만 담는다', () => {
    const accepts = (item: unknown) =>
      notificationListResponseSchema.safeParse({
        items: [item],
        pageInfo: { hasNextPage: false, nextCursor: null },
      }).success;
    const line = {
      count: 2,
      report: { targetType: 'PROFILE', targetNickname: '바쁜 수달', targetWithdrawn: false },
    };
    const item = { ...sentSamples.REPORT_RECEIVED, line };

    expect(accepts(item)).toBe(true);
    expect(sentList.some(accepts)).toBe(false);
    for (const broken of [
      { ...line, count: 0 },
      { ...line, reporterUserId: 'user-1' },
      { ...line, report: { ...line.report, targetUserId: 'user-2' } },
      { ...line, report: { targetType: 'PROFILE', targetLabel: '바쁜 수달님' } },
    ]) {
      expect([broken, accepts({ ...item, line: broken })]).toEqual([broken, false]);
    }
  });

  it('안 읽은 수는 0 이상의 정수다', () => {
    expect(notificationUnreadCountResponseSchema.parse({ unreadCount: 0 })).toEqual({
      unreadCount: 0,
    });
    for (const unreadCount of [-1, 1.5, '3']) {
      expect(notificationUnreadCountResponseSchema.safeParse({ unreadCount }).success).toBe(false);
    }
  });

  it('하나 읽음은 알림 id와 읽은 시각만, 여러 개·모두 읽음은 바뀐 수와 읽은 시각만 담는다', () => {
    const one = { id: 'notification-1', readAt: occurredAt };
    const many = { updatedCount: 0, readAt: occurredAt };
    expect(markNotificationReadResponseSchema.parse(one)).toEqual(one);
    expect(markNotificationsReadResponseSchema.parse(many)).toEqual(many);
    expect(
      markNotificationReadResponseSchema.safeParse({
        ...one,
        sender: sentSamples.REPORT_RECEIVED.sender,
      }).success,
    ).toBe(false);
    for (const field of ['notFoundIds', 'skippedIds', 'updatedIds']) {
      expect([
        field,
        markNotificationsReadResponseSchema.safeParse({ ...many, [field]: ids(1) }).success,
      ]).toEqual([field, false]);
    }
  });
});

describe('알림 실시간 event', () => {
  const event = {
    schemaVersion: 2,
    eventId: 'event-1',
    eventType: 'notification.created',
    occurredAt,
    payload: { notification: sentSamples.CHAT_THREAD_CREATED },
  };

  it('namespace와 event 이름은 사용자 API가 여는 값이다', () => {
    expect(NOTIFICATION_REALTIME_NAMESPACE).toBe('/notifications');
    expect(NOTIFICATION_REALTIME_EVENT_NAME).toBe('notification.event');
  });

  it('version 2 event를 받고 옛 version·cursor 칸·회원 id 칸은 거절한다', () => {
    expect(notificationCreatedEventSchema.parse(event)).toEqual(event);
    for (const wrong of [
      { ...event, schemaVersion: 1 },
      { ...event, cursor: 'event-1' },
      { ...event, recipientUserId: 'user-1' },
      { ...event, payload: { ...event.payload, recipientUserId: 'user-1' } },
      { ...event, eventType: 'notification.read' },
    ]) {
      expect(notificationCreatedEventSchema.safeParse(wrong).success).toBe(false);
    }
  });
});
