import { describe, expect, it, vi } from 'vitest';
import {
  replyToSupportTicket,
  resolveSupportTicket,
  type SupportTicketWriteClient,
} from './operator-actions.js';

const now = new Date('2026-12-22T03:00:00.000Z');
const readAt = new Date('2026-12-22T01:00:00.000Z');
const actor = { type: 'OPERATOR', auditEventId: 'audit-1' } as const;

function fakeClient(options: { status?: string; missing?: boolean; written?: number } = {}) {
  const calls: string[] = [];
  const findUnique = vi.fn(() =>
    Promise.resolve(
      options.missing
        ? null
        : {
            id: 'ticket-1',
            requesterUserId: 'member-1',
            status: options.status ?? 'WAITING_OPERATOR',
            statusChangedAt: readAt,
          },
    ),
  );
  const updateMany = vi.fn(() => {
    calls.push('ticket');
    return Promise.resolve({ count: options.written ?? 1 });
  });
  const create = vi.fn(() => {
    calls.push('message');
    return Promise.resolve({ id: 'message-1' });
  });
  const tx = {
    supportTicket: { findUnique, updateMany },
    supportTicketMessage: { create },
  } as unknown as SupportTicketWriteClient;
  return { tx, calls, updateMany, create };
}

describe('replyToSupportTicket', () => {
  it('읽은 상태와 시각을 조건으로 상태를 먼저 쓰고, 감사 사건 id가 든 운영자 메시지를 쓴다', async () => {
    const fake = fakeClient();

    await expect(
      replyToSupportTicket(fake.tx, {
        ticketId: 'ticket-1',
        actor,
        now,
        body: '답변',
        status: 'WAITING_USER',
      }),
    ).resolves.toEqual({
      ticketId: 'ticket-1',
      requesterUserId: 'member-1',
      status: 'WAITING_USER',
      closedAt: null,
      statusChangedAt: now,
      messageId: 'message-1',
    });

    expect(fake.calls).toEqual(['ticket', 'message']);
    expect(fake.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'ticket-1', status: 'WAITING_OPERATOR', statusChangedAt: readAt },
      data: {
        status: 'WAITING_USER',
        statusChangedAt: now,
        closedAt: null,
        lastMessageAt: now,
        updatedAt: now,
      },
    });
    expect(fake.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        ticketId: 'ticket-1',
        senderType: 'OPERATOR',
        operatorAuditEventId: 'audit-1',
        body: '답변',
        createdAt: now,
      },
      select: { id: true },
    });
  });

  it.each(['RESOLVED', 'CLOSED'] as const)('%s로 답하면 끝난 시각을 적는다', async (status) => {
    const fake = fakeClient({ status: 'OPEN' });

    await expect(
      replyToSupportTicket(fake.tx, { ticketId: 'ticket-1', actor, now, body: '답변', status }),
    ).resolves.toMatchObject({ status, closedAt: now });
  });

  it('상태가 같은 답변도 시각을 앞 값보다 늦게 쓴다', async () => {
    const fake = fakeClient({ status: 'WAITING_USER' });

    await expect(
      replyToSupportTicket(fake.tx, {
        ticketId: 'ticket-1',
        actor,
        now: readAt,
        body: '답변',
        status: 'WAITING_USER',
      }),
    ).resolves.toMatchObject({ statusChangedAt: new Date(readAt.getTime() + 1) });
  });

  it('읽은 뒤 바뀐 문의면 메시지를 쓰지 않고 이미 처리됨으로 끝난다', async () => {
    const fake = fakeClient({ written: 0 });

    await expect(
      replyToSupportTicket(fake.tx, {
        ticketId: 'ticket-1',
        actor,
        now,
        body: '답변',
        status: 'WAITING_USER',
      }),
    ).rejects.toMatchObject({ code: 'TICKET_ALREADY_HANDLED' });
    expect(fake.create).not.toHaveBeenCalled();
  });

  it('운영자가 본 시각이 지금 값이면 답하고, 다르면 아무것도 쓰지 않고 이미 처리됨으로 끝난다', async () => {
    const input = {
      ticketId: 'ticket-1',
      actor,
      now,
      body: '답변',
      status: 'WAITING_USER',
    } as const;
    const seen = fakeClient();
    await expect(
      replyToSupportTicket(seen.tx, { ...input, expectedStatusChangedAt: new Date(readAt) }),
    ).resolves.toMatchObject({ status: 'WAITING_USER' });

    const changed = fakeClient();
    await expect(
      replyToSupportTicket(changed.tx, {
        ...input,
        expectedStatusChangedAt: new Date(readAt.getTime() - 1),
      }),
    ).rejects.toMatchObject({ code: 'TICKET_ALREADY_HANDLED' });
    expect(changed.calls).toEqual([]);
  });

  it.each([
    ['없는 문의', { missing: true }, 'TICKET_NOT_FOUND'],
    ['닫힌 문의', { status: 'CLOSED' }, 'TICKET_CLOSED'],
  ])('%s에는 아무것도 쓰지 않는다', async (_name, state, code) => {
    const fake = fakeClient(state);

    await expect(
      replyToSupportTicket(fake.tx, {
        ticketId: 'ticket-1',
        actor,
        now,
        body: '답변',
        status: 'WAITING_USER',
      }),
    ).rejects.toMatchObject({ code });
    expect(fake.calls).toEqual([]);
  });
});

describe('resolveSupportTicket', () => {
  it('메시지와 마지막 글 시각 없이 상태와 끝난 시각만 쓴다', async () => {
    const fake = fakeClient();

    await expect(
      resolveSupportTicket(fake.tx, { ticketId: 'ticket-1', actor, now, status: 'RESOLVED' }),
    ).resolves.toEqual({
      ticketId: 'ticket-1',
      requesterUserId: 'member-1',
      status: 'RESOLVED',
      closedAt: now,
      statusChangedAt: now,
    });
    expect(fake.calls).toEqual(['ticket']);
    expect(fake.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: 'ticket-1', status: 'WAITING_OPERATOR', statusChangedAt: readAt },
      data: { status: 'RESOLVED', statusChangedAt: now, closedAt: now, updatedAt: now },
    });
  });

  it.each([
    ['이미 해결된 문의를 다시 해결', { status: 'RESOLVED' }, 'TICKET_ALREADY_HANDLED', 0],
    ['닫힌 문의를 해결', { status: 'CLOSED' }, 'TICKET_CLOSED', 0],
    ['읽은 뒤 바뀐 문의를 해결', { written: 0 }, 'TICKET_ALREADY_HANDLED', 1],
  ])('%s하면 거절한다', async (_name, state, code, writes) => {
    const fake = fakeClient(state);

    await expect(
      resolveSupportTicket(fake.tx, { ticketId: 'ticket-1', actor, now, status: 'RESOLVED' }),
    ).rejects.toMatchObject({ code });
    expect(fake.calls).toHaveLength(writes);
  });

  it('운영자가 본 시각과 지금 값이 다르면 쓰지 않는다', async () => {
    const fake = fakeClient();

    await expect(
      resolveSupportTicket(fake.tx, {
        ticketId: 'ticket-1',
        actor,
        now,
        status: 'CLOSED',
        expectedStatusChangedAt: now,
      }),
    ).rejects.toMatchObject({ code: 'TICKET_ALREADY_HANDLED' });
    expect(fake.calls).toEqual([]);
  });
});
