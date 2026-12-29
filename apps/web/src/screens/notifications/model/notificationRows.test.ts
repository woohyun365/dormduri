import type {
  ReceivedNotification,
  ReceivedNotificationListItem,
} from '@repo/notifications-contract';
import { describe, expect, it } from 'vitest';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { notificationCopy, notificationKindLines, notificationSentence } from './notificationCopy';
import {
  byDay,
  notificationDay,
  toNotificationRow,
  type NotificationRow,
} from './notificationRows';

const occurredAt = '2026-12-22T01:00:00.000Z';
const now = new Date('2026-12-22T01:12:00.000Z');
const base = { id: 'n1', readAt: null, createdAt: occurredAt };
const service = { type: 'SYSTEM', displayName: '돔두리' } as const;
const operators = { type: 'OPERATOR', displayName: '돔두리 운영팀' } as const;

const received: ReceivedNotification[] = [
  {
    ...base,
    kind: 'SUPPORT_TICKET_CREATED',
    target: { type: 'SUPPORT_TICKET', id: 't/1' },
    payload: { status: 'OPEN', category: 'ACCOUNT', occurredAt },
    sender: service,
    subject: '로그인이 안 돼요',
  },
  {
    ...base,
    kind: 'SUPPORT_TICKET_REPLIED',
    target: { type: 'SUPPORT_TICKET', id: 't/1' },
    payload: { status: 'WAITING_USER', occurredAt },
    sender: operators,
    subject: null,
  },
  {
    ...base,
    kind: 'REPORT_RECEIVED',
    target: { type: 'REPORT', id: 'r1' },
    payload: { status: 'RECEIVED', occurredAt },
    sender: service,
    subject: null,
  },
  {
    ...base,
    kind: 'CHAT_THREAD_CREATED',
    target: { type: 'CHAT_THREAD', id: 'c1' },
    payload: { occurredAt },
    sender: { type: 'USER', displayName: '민지' },
    subject: null,
  },
];

const say = (item: ReceivedNotificationListItem) => {
  const { name, rest } = notificationSentence(toNotificationRow(item, now));
  return `[${name}]${rest}`;
};

describe('a notification as a row', () => {
  it('opens the inquiry of a support notification and names its subject and sender', () => {
    const [created, replied] = received.map((item) => toNotificationRow(item, now));
    expect(created).toEqual({
      id: 'n1',
      kind: 'SUPPORT_TICKET_CREATED',
      subject: '로그인이 안 돼요',
      sender: '돔두리',
      at: '12분 전',
      day: 'today',
      unread: true,
      path: '/support/inquiries/t%2F1',
    });
    expect(replied).toMatchObject({ sender: '돔두리 운영팀', path: '/support/inquiries/t%2F1' });
    expect(replied?.subject).toBeUndefined();
  });

  it('opens the inquiry whose handling the operators ended', () => {
    const resolved: ReceivedNotification = {
      ...base,
      kind: 'SUPPORT_TICKET_RESOLVED',
      target: { type: 'SUPPORT_TICKET', id: 't/1' },
      payload: { status: 'RESOLVED', occurredAt },
      sender: operators,
      subject: '로그인이 안 돼요',
    };
    expect(toNotificationRow(resolved, now)).toMatchObject({
      kind: 'SUPPORT_TICKET_RESOLVED',
      subject: '로그인이 안 돼요',
      sender: '돔두리 운영팀',
      path: '/support/inquiries/t%2F1',
    });
    expect(say(resolved)).toBe('[로그인이 안 돼요] 문의 처리가 끝났어요.');
  });

  it('opens the report of a report notification, and nothing for a chat, whose page does not exist yet', () => {
    const [, , report, chat] = received.map((item) => toNotificationRow(item, now));
    expect(report?.path).toBe('/account/records/reports/r1');
    expect(chat).toMatchObject({ sender: '민지', fromMember: true });
    expect(chat?.path).toBeUndefined();
  });

  it('opens the report whose review ended and the record of a measure or a profile guide', () => {
    const opened: ReceivedNotification[] = [
      {
        ...base,
        kind: 'REPORT_RESOLVED',
        target: { type: 'REPORT', id: 'r1' },
        payload: { status: 'RESOLVED', outcome: 'NO_ACTION', occurredAt },
        sender: operators,
        subject: null,
      },
      {
        ...base,
        kind: 'ENFORCEMENT_APPLIED',
        target: { type: 'ENFORCEMENT', id: 'content-measure.m1' },
        payload: { enforcement: 'CONTENT_HIDDEN', reason: 'FALSE_PROFILE', occurredAt },
        sender: operators,
        subject: null,
      },
      {
        ...base,
        kind: 'PROFILE_FEEDBACK',
        target: { type: 'ENFORCEMENT', id: 'sanction.s1' },
        payload: { reason: 'FALSE_PROFILE', occurredAt },
        sender: operators,
        subject: null,
      },
    ];
    expect(opened.map((item) => toNotificationRow(item, now).path)).toEqual([
      '/account/records/reports/r1',
      '/account/records/measures/content-measure.m1',
      '/account/records/measures/sanction.s1',
    ]);
  });

  it('opens the record of a measure an operator took back', () => {
    const lifted: ReceivedNotification = {
      ...base,
      kind: 'ENFORCEMENT_LIFTED',
      target: { type: 'ENFORCEMENT', id: 'sanction.s1' },
      payload: { enforcement: 'SUSPENSION', accountReopened: true, occurredAt },
      sender: operators,
      subject: null,
    };
    expect(toNotificationRow(lifted, now)).toMatchObject({
      kind: 'ENFORCEMENT_LIFTED',
      path: '/account/records/measures/sanction.s1',
    });
  });

  it.each([
    ['RESTORED', '[닉네임 변경]이 취소돼 원래 닉네임으로 돌아왔어요.'],
    ['KEPT_MEMBER_CHOICE', '[닉네임 변경]이 취소됐어요. 그사이 새로 바꾼 닉네임은 그대로예요.'],
    [
      'KEPT_ORIGINAL_TAKEN',
      '[닉네임 변경]이 취소됐어요. 원래 닉네임은 다른 회원이 쓰고 있어 지금 닉네임을 그대로 두었어요.',
    ],
  ] as const)(
    'opens the record of a replaced nickname and says which one a restore left (%s)',
    (nickname, line) => {
      const target = { type: 'ENFORCEMENT', id: 'content-measure.m1' } as const;
      const about = { ...base, target, sender: operators, subject: null };
      const enforced: ReceivedNotification = {
        ...about,
        kind: 'NICKNAME_ENFORCED',
        payload: { reason: 'HATE_OR_DISCRIMINATION', occurredAt },
      };
      const restored: ReceivedNotification = {
        ...about,
        kind: 'NICKNAME_RESTORED',
        payload: { nickname, occurredAt },
      };
      const path = '/account/records/measures/content-measure.m1';
      expect(toNotificationRow(enforced, now)).toMatchObject({ path });
      expect(toNotificationRow(enforced, now).subject).toBeUndefined();
      expect(toNotificationRow(restored, now)).toMatchObject({ path });
      expect(say(enforced)).toBe('[닉네임]이 운영 정책에 따라 바뀌었어요.');
      expect(say(restored)).toBe(line);
    },
  );

  it('starts the sentence with the name of what it is about', () => {
    const [created, replied, report, chat] = received as [
      ReceivedNotificationListItem,
      Extract<ReceivedNotificationListItem, { kind: 'SUPPORT_TICKET_REPLIED' }>,
      Extract<ReceivedNotificationListItem, { kind: 'REPORT_RECEIVED' }>,
      ReceivedNotificationListItem,
    ];
    const named = { ...replied, subject: '로그인이 안 돼요' };
    const about = (targetType: string) => ({
      ...report,
      line: {
        count: 1,
        report: { targetType, targetNickname: '바쁜수달', targetWithdrawn: false },
      },
    });
    expect(say(created)).toBe('[로그인이 안 돼요] 문의가 접수됐어요.');
    expect(say(named)).toBe('[로그인이 안 돼요] 문의에 답변이 왔어요.');
    expect(say({ ...named, line: { count: 3, report: null } })).toBe(
      '[로그인이 안 돼요] 문의에 답변이 3개 왔어요.',
    );
    expect(say(replied)).toBe('[문의]에 답변이 왔어요.');
    expect(say(about('PROFILE'))).toBe('[프로필 · 바쁜수달님 신고]가 접수됐어요.');
    // A kind of report this build does not know, and a report whose record is gone.
    expect(say(about('NEW_KIND'))).toBe('[바쁜수달님 신고]가 접수됐어요.');
    expect(say({ ...report, line: { count: 1, report: null } })).toBe('[신고]가 접수됐어요.');
    expect(say(chat)).toBe('[민지]님과 새 대화가 시작됐어요.');
  });

  it('draws a kind this build does not know as one general line', () => {
    const unknown = { ...base, kind: 'UNKNOWN', readAt: occurredAt } as const;
    const row = toNotificationRow(unknown, now);
    expect(row).toEqual({
      id: 'n1',
      kind: 'UNKNOWN',
      at: '12분 전',
      day: 'today',
      unread: false,
    });
    expect(say(unknown)).toBe('[]새 소식이 있어요.');
  });

  it('says every kind in words for members', () => {
    const words = JSON.stringify([notificationCopy, Object.values(notificationKindLines)]);
    expect(words).not.toMatch(INTERNAL_COPY_PATTERN);
    expect(new Set(Object.values(notificationKindLines)).size).toBe(13);
  });
});

describe('the day groups', () => {
  // 2026-12-24 is a Thursday; 15:00 UTC is midnight in Korea.
  const thursday = new Date('2026-12-24T03:00:00.000Z');
  it.each([
    ['2026-12-23T15:00:00.000Z', 'today'],
    ['2026-12-23T14:59:59.999Z', 'week'],
    ['2026-12-22T14:59:59.999Z', 'week'],
    ['2026-12-20T15:00:00.000Z', 'week'],
    ['2026-12-20T14:59:59.999Z', 'earlier'],
    ['2026-12-25T00:00:00.000Z', 'today'],
  ])('puts %s under %s', (createdAt, day) => {
    expect(notificationDay(createdAt, thursday)).toBe(day);
  });

  it('starts the week on Monday, so on a Monday yesterday is already before it', () => {
    const monday = new Date('2026-12-21T03:00:00.000Z');
    expect(notificationDay('2026-12-20T03:00:00.000Z', monday)).toBe('earlier');
    expect(notificationDay('2026-12-19T03:00:00.000Z', monday)).toBe('earlier');
  });

  it('keeps the order inside a day and leaves the empty days out', () => {
    const row = (id: string, day: NotificationRow['day']): NotificationRow => ({
      id,
      kind: 'REPORT_RECEIVED',
      at: '',
      day,
      unread: false,
    });
    expect(byDay([row('a', 'today'), row('b', 'today'), row('c', 'earlier')])).toEqual([
      { day: 'today', rows: [row('a', 'today'), row('b', 'today')] },
      { day: 'earlier', rows: [row('c', 'earlier')] },
    ]);
  });
});
