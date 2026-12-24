import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyMemberRestriction,
  findEndedSuspensionUserIds,
  isActiveMember,
  type MemberRestrictionClient,
  type MemberRestrictionWrite,
} from './member-restriction.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const UNTIL = new Date('2026-12-31T03:00:00.000Z');

interface Account {
  readonly status: string;
  readonly suspendedUntil: Date | null;
  readonly deletedAt: Date | null;
}

const ACTIVE: Account = { status: 'ACTIVE', suspendedUntil: null, deletedAt: null };
const SUSPENDED: Account = { status: 'SUSPENDED', suspendedUntil: UNTIL, deletedAt: null };

describe('applyMemberRestriction', () => {
  const findUnique = vi.fn((_input: unknown) => Promise.resolve<Account | null>(ACTIVE));
  const updateMany = vi.fn((_input: unknown) => Promise.resolve({ count: 1 }));
  const create = vi.fn((_input: unknown) => Promise.resolve({ id: 'change-1' }));
  const signal = { send: vi.fn((_tx: unknown, _userIds: readonly string[]) => Promise.resolve()) };
  const tx = {
    userAccount: { findUnique, updateMany },
    accountChangeEvent: { create },
  } as unknown as MemberRestrictionClient;
  const apply = (
    restriction: MemberRestrictionWrite['restriction'],
    operatorAuditEventId: string | null = 'audit-1',
  ) =>
    applyMemberRestriction(tx, {
      userId: 'member-1',
      restriction,
      operatorAuditEventId,
      now: NOW,
      sessionEndSignal: signal,
    });

  beforeEach(() => {
    findUnique.mockResolvedValue(ACTIVE);
    updateMany.mockResolvedValue({ count: 1 });
    signal.send.mockResolvedValue();
  });

  it.each([
    ['SUSPENDED', UNTIL, 'ACCOUNT_SUSPENDED'],
    ['SUSPENDED', null, 'ACCOUNT_SUSPENDED'],
    ['BANNED', null, 'ACCOUNT_BANNED'],
  ] as const)(
    'writes %s until %s, records it and closes the connections',
    async (status, until, type) => {
      await expect(apply({ status, until })).resolves.toBe(true);

      expect(updateMany).toHaveBeenCalledExactlyOnceWith({
        where: { id: 'member-1', deletedAt: null },
        data: { status, suspendedUntil: until, updatedAt: NOW },
      });
      // The record names the audit row alone: no reason and no period.
      expect(create).toHaveBeenCalledExactlyOnceWith({
        data: {
          userId: 'member-1',
          type,
          actorType: 'ADMIN',
          operatorAuditEventId: 'audit-1',
          createdAt: NOW,
        },
        select: { id: true },
      });
      expect(signal.send).toHaveBeenCalledExactlyOnceWith(tx, ['member-1']);
    },
  );

  it('opens an account whose suspension ran out as the system, without a signal', async () => {
    findUnique.mockResolvedValue(SUSPENDED);

    await expect(apply({ status: 'ACTIVE', until: null }, null)).resolves.toBe(true);

    expect(create.mock.calls).toMatchObject([
      [{ data: { type: 'SUSPENSION_ENDED', actorType: 'SYSTEM', operatorAuditEventId: null } }],
    ]);
    expect(signal.send).not.toHaveBeenCalled();
  });

  it.each([
    ['is gone', null],
    ['has withdrawn', { ...ACTIVE, deletedAt: NOW }],
    ['is in that state already', { ...SUSPENDED, suspendedUntil: new Date(UNTIL) }],
  ])('writes nothing when the member %s', async (_name, account) => {
    findUnique.mockResolvedValue(account);

    await expect(apply({ status: 'SUSPENDED', until: UNTIL })).resolves.toBe(false);
    expect(updateMany).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(signal.send).not.toHaveBeenCalled();
  });

  it('records nothing when the member withdraws between the read and the write', async () => {
    updateMany.mockResolvedValue({ count: 0 });

    await expect(apply({ status: 'BANNED', until: null })).resolves.toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(signal.send).not.toHaveBeenCalled();
  });

  it('fails with the signal when it cannot name the member', async () => {
    signal.send.mockRejectedValue(new Error('notify failed'));

    await expect(apply({ status: 'BANNED', until: null })).rejects.toThrow('notify failed');
  });
});

describe('isActiveMember', () => {
  it.each([
    ['a member', { deletedAt: null }, true],
    ['one who has withdrawn', { deletedAt: NOW }, false],
    ['a missing row', null, false],
  ])('answers %s', async (_name, account, expected) => {
    const client = {
      userAccount: { findUnique: () => Promise.resolve(account) },
    } as unknown as MemberRestrictionClient;

    await expect(isActiveMember(client, 'member-1')).resolves.toBe(expected);
  });
});

describe('findEndedSuspensionUserIds', () => {
  it('reads suspended members whose end has come, and none that has withdrawn', async () => {
    const findMany = vi.fn((_input: unknown) => Promise.resolve([{ id: 'member-1' }]));
    const client = { userAccount: { findMany } } as unknown as MemberRestrictionClient;

    await expect(findEndedSuspensionUserIds(client, NOW)).resolves.toEqual(['member-1']);
    // A suspension without an end has no time to compare, so it never matches.
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { status: 'SUSPENDED', suspendedUntil: { lte: NOW }, deletedAt: null },
      }),
    );
  });
});
