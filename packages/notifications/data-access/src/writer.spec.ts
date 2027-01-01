import { describe, expect, it, vi } from 'vitest';
import { notificationSourceEventKeys } from './source-event-key.js';
import {
  writeNotification,
  type NotificationWriteInput,
  type NotificationWriterClient,
} from './writer.js';

const occurredAt = new Date('2026-12-22T01:00:00.000Z');

function fakeClient(options: { duplicateOf?: string } = {}) {
  const calls: string[] = [];
  const createManyAndReturn = vi.fn(() => {
    calls.push('notification');
    return Promise.resolve(options.duplicateOf ? [] : [{ id: 'notification-1' }]);
  });
  const findUnique = vi.fn(() =>
    Promise.resolve(options.duplicateOf ? { id: options.duplicateOf } : null),
  );
  const create = vi.fn(() => {
    calls.push('outbox');
    return Promise.resolve({ id: 'outbox-1' });
  });
  const createMail = vi.fn(() => {
    calls.push('mail');
    return Promise.resolve({ id: 'mail-1' });
  });
  const queryRawTyped = vi.fn(() => {
    calls.push('signal');
    return Promise.resolve([]);
  });
  const client = {
    userNotification: { createManyAndReturn, findUnique },
    notificationOutboxEvent: { create },
    notificationMailOutboxEvent: { create: createMail },
    $queryRawTyped: queryRawTyped,
  } as unknown as NotificationWriterClient;
  return { client, calls, createManyAndReturn, findUnique, create, createMail, queryRawTyped };
}

const replied: NotificationWriteInput = {
  kind: 'SUPPORT_TICKET_REPLIED',
  recipientUserId: 'member-1',
  sender: { type: 'OPERATOR' },
  sourceEventKey: notificationSourceEventKeys.supportTicketReplied('message-1'),
  targetId: 'ticket-1',
  payload: { status: 'WAITING_USER', occurredAt: occurredAt.toISOString() },
  occurredAt,
};

const decided: NotificationWriteInput = {
  kind: 'SUPPORT_APPEAL_RESOLVED',
  recipientUserId: 'member-1',
  sender: { type: 'OPERATOR' },
  sourceEventKey: notificationSourceEventKeys.supportAppealDecided('ticket-1'),
  targetId: 'ticket-1',
  payload: { outcome: 'UPHELD', occurredAt: occurredAt.toISOString() },
  occurredAt,
};

describe('writeNotification', () => {
  it('같은 transaction에 알림 행, 내용 없는 대기열 행과 메일 대기 행, 깨우기 신호를 차례로 쓴다', async () => {
    const fake = fakeClient();

    await expect(
      writeNotification(fake.client, decided, { outboxChannel: 'channel-1' }),
    ).resolves.toEqual({
      notificationId: 'notification-1',
      created: true,
    });

    expect(fake.calls).toEqual(['notification', 'outbox', 'mail', 'signal']);
    expect(fake.createManyAndReturn).toHaveBeenCalledWith({
      data: [
        {
          recipientUserId: 'member-1',
          kind: 'SUPPORT_APPEAL_RESOLVED',
          actorType: 'OPERATOR',
          actorUserId: null,
          sourceEventKey: 'support-ticket:ticket-1:appeal-decided',
          targetType: 'SUPPORT_TICKET',
          targetId: 'ticket-1',
          payload: { outcome: 'UPHELD', occurredAt: occurredAt.toISOString() },
          createdAt: occurredAt,
        },
      ],
      skipDuplicates: true,
      select: { id: true },
    });
    expect(fake.create).toHaveBeenCalledWith({
      data: { notificationId: 'notification-1', availableAt: occurredAt, createdAt: occurredAt },
      select: { id: true },
    });
    expect(fake.createMail).toHaveBeenCalledWith({
      data: { notificationId: 'notification-1', availableAt: occurredAt, createdAt: occurredAt },
      select: { id: true },
    });
    expect(fake.queryRawTyped).toHaveBeenCalledTimes(1);
  });

  it('메일로 보내지 않는 종류는 메일 대기 행을 쓰지 않는다', async () => {
    const fake = fakeClient();

    await writeNotification(
      fake.client,
      {
        kind: 'SUPPORT_TICKET_CREATED',
        recipientUserId: 'member-1',
        sender: { type: 'SYSTEM' },
        sourceEventKey: notificationSourceEventKeys.supportTicketCreated('ticket-1'),
        targetId: 'ticket-1',
        payload: { status: 'OPEN', category: 'ACCOUNT', occurredAt: occurredAt.toISOString() },
        occurredAt,
      },
      { outboxChannel: 'channel-1' },
    );

    expect(fake.calls).toEqual(['notification', 'outbox', 'signal']);
    expect(fake.createMail).not.toHaveBeenCalled();
  });

  it('문의의 답변은 메일 대기 행을 쓰지 않는다', async () => {
    const fake = fakeClient();

    await writeNotification(fake.client, replied, { outboxChannel: 'channel-1' });

    expect(fake.calls).toEqual(['notification', 'outbox', 'signal']);
  });

  it.each([
    ['SUSPENSION', ['notification', 'outbox', 'mail', 'signal']],
    ['WARNING', ['notification', 'outbox', 'signal']],
  ] as const)('조치 고지는 조치 종류로 메일 대기 행을 가른다: %s', async (enforcement, calls) => {
    const fake = fakeClient();

    await writeNotification(
      fake.client,
      {
        kind: 'ENFORCEMENT_APPLIED',
        recipientUserId: 'member-1',
        sender: { type: 'OPERATOR' },
        sourceEventKey: notificationSourceEventKeys.enforcementApplied('sanction.sanction-1'),
        targetId: 'sanction.sanction-1',
        payload: { enforcement, reason: 'THREAT', occurredAt: occurredAt.toISOString() },
        occurredAt,
      },
      { outboxChannel: 'channel-1' },
    );

    expect(fake.calls).toEqual(calls);
  });

  it('회원이 보낸 알림만 보낸 회원 id를 적는다', async () => {
    const fake = fakeClient();

    await writeNotification(
      fake.client,
      {
        kind: 'CHAT_THREAD_CREATED',
        recipientUserId: 'member-2',
        sender: { type: 'USER', userId: 'member-1' },
        sourceEventKey: notificationSourceEventKeys.chatThreadCreated('thread-1'),
        targetId: 'thread-1',
        payload: { occurredAt: occurredAt.toISOString() },
        occurredAt,
      },
      { outboxChannel: 'channel-1' },
    );

    expect(fake.createManyAndReturn).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          expect.objectContaining({
            actorType: 'USER',
            actorUserId: 'member-1',
            targetType: 'CHAT_THREAD',
          }),
        ],
      }),
    );
  });

  it('받는 회원이 이 사건의 알림을 이미 가졌으면 대기열 행과 신호 없이 그 알림 id를 돌려준다', async () => {
    const fake = fakeClient({ duplicateOf: 'notification-0' });

    await expect(
      writeNotification(fake.client, replied, { outboxChannel: 'channel-1' }),
    ).resolves.toEqual({
      notificationId: 'notification-0',
      created: false,
    });

    expect(fake.findUnique).toHaveBeenCalledWith({
      where: {
        recipientUserId_sourceEventKey: {
          recipientUserId: 'member-1',
          sourceEventKey: 'support-ticket-message:message-1',
        },
      },
      select: { id: true },
    });
    expect(fake.create).not.toHaveBeenCalled();
    expect(fake.createMail).not.toHaveBeenCalled();
    expect(fake.queryRawTyped).not.toHaveBeenCalled();
  });

  it.each([
    ['본문', { status: 'WAITING_USER', occurredAt: occurredAt.toISOString(), body: '답변 원문' }],
    [
      '대상 id',
      { status: 'WAITING_USER', occurredAt: occurredAt.toISOString(), supportTicketId: 'ticket-1' },
    ],
    [
      '회원 id',
      { status: 'WAITING_USER', occurredAt: occurredAt.toISOString(), recipientUserId: 'member-1' },
    ],
    ['그 종류에 없는 상태', { status: 'OPEN', occurredAt: occurredAt.toISOString() }],
  ])('payload에 %s이 있으면 아무것도 쓰지 않고 거절한다', async (_name, payload) => {
    const fake = fakeClient();

    await expect(
      writeNotification(fake.client, { ...replied, payload } as unknown as NotificationWriteInput, {
        outboxChannel: 'channel-1',
      }),
    ).rejects.toThrow();

    expect(fake.calls).toEqual([]);
  });
});
