import { describe, expect, it } from 'vitest';
import {
  notificationCreatedEventSchema,
  notificationKindSchema,
  notificationListResponseSchema,
  receivedMarkNotificationReadResponseSchema,
  receivedMarkNotificationsReadResponseSchema,
  receivedNotificationCreatedEventSchema,
  receivedNotificationListResponseSchema,
  receivedNotificationSchema,
  receivedNotificationUnreadCountResponseSchema,
  type ReceivedNotification,
} from '@repo/notifications-contract';
import {
  generalNotification,
  newerNotification,
  occurredAt,
  sentLines,
  sentList,
  sentSamples,
} from './notification-samples.js';

const event = {
  schemaVersion: 2,
  eventId: 'event-1',
  eventType: 'notification.created',
  occurredAt,
  payload: { notification: sentSamples.SUPPORT_TICKET_CREATED },
};

describe('클라이언트가 받는 알림', () => {
  it.each(sentList)('서버가 내보낸 $kind 알림을 그대로 읽는다', (sent) => {
    expect(receivedNotificationSchema.parse(sent)).toEqual(sent);
  });

  it('아는 종류에 늘어난 칸은 어느 자리에 있어도 버린다', () => {
    const sent = sentSamples.SUPPORT_TICKET_REPLIED;
    expect(
      receivedNotificationSchema.parse({
        ...sent,
        priority: 'HIGH',
        target: { ...sent.target, url: '/support/ticket-1' },
        payload: { ...sent.payload, reopened: true },
        sender: { ...sent.sender, avatar: 'operator' },
      }),
    ).toEqual(sent);
  });

  it('모르는 종류는 id와 시각만 남긴 일반 알림이 되고 다시 읽어도 같다', () => {
    const general = receivedNotificationSchema.parse(newerNotification);
    expect(general).toEqual(generalNotification);
    expect(receivedNotificationSchema.parse(general)).toEqual(general);
  });

  it('모르는 종류라도 id나 시각이 틀리면 거절한다', () => {
    for (const wrong of [
      { ...newerNotification, id: '' },
      { ...newerNotification, readAt: undefined },
      { ...newerNotification, createdAt: 'yesterday' },
      { ...newerNotification, kind: '' },
      { ...newerNotification, kind: null },
    ]) {
      expect([wrong, receivedNotificationSchema.safeParse(wrong).success]).toEqual([wrong, false]);
    }
  });

  it.each(notificationKindSchema.options)(
    '%s 알림의 칸이 빠지거나 틀리면 일반 알림으로 바꾸지 않고 거절한다',
    (kind) => {
      const sent = sentSamples[kind];
      for (const wrong of [
        { ...sent, target: undefined },
        { ...sent, target: { type: 'SEASON', id: 'season-1' } },
        { ...sent, payload: { ...sent.payload, occurredAt: undefined } },
        { ...sent, sender: undefined },
        { ...sent, sender: { type: 'ADMIN', displayName: '돔두리' } },
        { ...sent, subject: undefined },
      ]) {
        expect([wrong, receivedNotificationSchema.safeParse(wrong).success]).toEqual([
          wrong,
          false,
        ]);
      }
    },
  );

  it('일반 알림은 종류로 좁혀지고 이동 대상이 없다', () => {
    const targetOf = (notification: ReceivedNotification) =>
      notification.kind === 'UNKNOWN' ? null : notification.target.type;

    expect(targetOf(receivedNotificationSchema.parse(newerNotification))).toBeNull();
    expect(targetOf(receivedNotificationSchema.parse(sentSamples.REPORT_RECEIVED))).toBe('REPORT');
  });
});

describe('클라이언트가 받는 응답과 event', () => {
  const pageInfo = { hasNextPage: true, nextCursor: 'cursor-1' };

  it('모르는 종류가 하나 섞인 목록에서 나머지를 그대로 읽고, 같은 목록을 내보내는 schema는 거절한다', () => {
    const list = { items: [sentLines[0], newerNotification, ...sentLines.slice(1)], pageInfo };
    const read = receivedNotificationListResponseSchema.parse(list);

    expect(read).toEqual({
      items: [sentLines[0], generalNotification, ...sentLines.slice(1)],
      pageInfo,
    });
    expect(receivedNotificationListResponseSchema.parse(read)).toEqual(read);
    expect(notificationListResponseSchema.safeParse(list).success).toBe(false);
  });

  it('줄 정보가 없는 옛 응답도 읽고, 줄의 모르는 칸은 버린다', () => {
    const line = { count: 2, report: null, muted: false };
    const read = receivedNotificationListResponseSchema.parse({
      items: [...sentList, { ...sentSamples.SUPPORT_TICKET_REPLIED, line }],
      pageInfo,
    });

    expect(read.items).toEqual([
      ...sentList,
      { ...sentSamples.SUPPORT_TICKET_REPLIED, line: { count: 2, report: null } },
    ]);
  });

  it('아는 종류의 잘못된 알림이 섞인 목록은 거절한다', () => {
    const broken = { ...sentSamples.REPORT_RECEIVED, payload: { status: 'RECEIVED' } };
    expect(
      receivedNotificationListResponseSchema.safeParse({ items: [broken], pageInfo }).success,
    ).toBe(false);
  });

  it('모르는 종류의 event도 일반 알림으로 읽고, 같은 event를 내보내는 schema는 거절한다', () => {
    const newer = { ...event, payload: { notification: newerNotification } };
    const read = receivedNotificationCreatedEventSchema.parse(newer);

    expect(read).toEqual({ ...event, payload: { notification: generalNotification } });
    expect(receivedNotificationCreatedEventSchema.parse(read)).toEqual(read);
    expect(notificationCreatedEventSchema.safeParse(newer).success).toBe(false);
  });

  it('응답과 event에 늘어난 칸은 버린다', () => {
    expect(
      receivedNotificationListResponseSchema.parse({
        items: [],
        pageInfo: { ...pageInfo, totalCount: 3 },
        filter: 'ALL',
      }),
    ).toEqual({ items: [], pageInfo });
    expect(
      receivedNotificationCreatedEventSchema.parse({
        ...event,
        cursor: 'event-1',
        payload: { ...event.payload, unreadCount: 3 },
      }),
    ).toEqual(event);
    expect(
      receivedNotificationUnreadCountResponseSchema.parse({ unreadCount: 3, capped: false }),
    ).toEqual({ unreadCount: 3 });
    expect(
      receivedMarkNotificationReadResponseSchema.parse({
        id: 'notification-1',
        readAt: occurredAt,
        unreadCount: 2,
      }),
    ).toEqual({ id: 'notification-1', readAt: occurredAt });
    expect(
      receivedMarkNotificationsReadResponseSchema.parse({
        updatedCount: 2,
        readAt: occurredAt,
        unreadCount: 0,
      }),
    ).toEqual({ updatedCount: 2, readAt: occurredAt });
  });
});
