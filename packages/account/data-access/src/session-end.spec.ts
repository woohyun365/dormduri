import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  endMemberSessions,
  MemberSessionEndError,
  type MemberSessionEndClient,
} from './session-end.js';

const NOW = new Date('2026-12-23T03:00:00.000Z');

describe('endMemberSessions', () => {
  const calls: string[] = [];
  const step = (name: string, answer: unknown) =>
    vi.fn((_input: unknown) => {
      calls.push(name);
      return Promise.resolve(answer);
    });
  let tx: {
    authSession: { updateMany: ReturnType<typeof step> };
    userAccount: { findUnique: ReturnType<typeof step> };
    authSecurityEvent: { create: ReturnType<typeof step> };
    accountChangeEvent: { create: ReturnType<typeof step> };
  };
  const signal = { send: vi.fn((_tx: unknown, _userIds: readonly string[]) => Promise.resolve()) };
  const end = () =>
    endMemberSessions(tx as unknown as MemberSessionEndClient, {
      userId: 'member-1',
      operatorAuditEventId: 'audit-1',
      now: NOW,
      sessionEndSignal: signal,
    });

  beforeEach(() => {
    calls.length = 0;
    signal.send.mockReset().mockImplementation(() => {
      calls.push('signal');
      return Promise.resolve();
    });
    tx = {
      authSession: { updateMany: step('sessions', { count: 2 }) },
      userAccount: { findUnique: step('account', { deletedAt: null }) },
      authSecurityEvent: { create: step('security event', { id: 'event-1' }) },
      accountChangeEvent: { create: step('account change', { id: 'change-1' }) },
    };
  });

  it('ends the sessions before it reads the account, and names the member when it ended any', async () => {
    await expect(end()).resolves.toEqual({ endedSessionCount: 2 });

    expect(calls).toEqual(['sessions', 'account', 'security event', 'account change', 'signal']);
    expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, ['member-1']);
  });

  it('counts only sessions that still hold: neither revoked nor expired', async () => {
    await end();

    expect(tx.authSession.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', revokedAt: null, expiresAt: { gt: NOW } },
      data: { revokedAt: NOW },
    });
  });

  it('writes the count to the security event and only the audit id of the operator to the account change', async () => {
    await end();

    expect(tx.authSecurityEvent.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        type: 'SESSION_REVOKE_ALL',
        severity: 'WARNING',
        targetUserId: 'member-1',
        metadata: { reason: 'revoke_all', revokedCount: 2 },
        createdAt: NOW,
      },
      select: { id: true },
    });
    expect(tx.accountChangeEvent.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        userId: 'member-1',
        type: 'SESSIONS_ENDED_BY_OPERATOR',
        actorType: 'ADMIN',
        operatorAuditEventId: 'audit-1',
        createdAt: NOW,
      },
      select: { id: true },
    });
  });

  it('sends nothing when it ended no session, and still writes both records', async () => {
    tx.authSession.updateMany = step('sessions', { count: 0 });

    await expect(end()).resolves.toEqual({ endedSessionCount: 0 });

    expect(signal.send).not.toHaveBeenCalled();
    expect(calls).toEqual(['sessions', 'account', 'security event', 'account change']);
  });

  it('fails with the signal when it cannot name the member', async () => {
    signal.send.mockRejectedValue(new Error('notify failed'));

    await expect(end()).rejects.toThrow('notify failed');
  });

  it.each([
    ['MEMBER_NOT_FOUND', null],
    ['MEMBER_WITHDRAWN', { deletedAt: NOW }],
  ])('refuses with %s before any record or signal', async (code, account) => {
    tx.userAccount.findUnique = step('account', account);

    await expect(end()).rejects.toEqual(expect.objectContaining({ code }));
    await expect(end()).rejects.toBeInstanceOf(MemberSessionEndError);

    expect(new Set(calls)).toEqual(new Set(['sessions', 'account']));
  });
});
