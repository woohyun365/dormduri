import { describe, expect, it, vi } from 'vitest';
import {
  changeOwnNickname,
  enforceMemberNickname,
  parseNicknameValue,
  readNicknameRestoration,
  restoreMemberNickname,
  toNicknameValue,
  type MemberNicknameChangeClient,
} from './member-nickname-change.js';

const NOW = new Date('2026-12-25T03:00:00.000Z');
const CHANGED_AT = new Date('2026-11-01T03:00:00.000Z');
const ORIGINAL = toNicknameValue('NiceGuy');
const TEMPORARY = toNicknameValue('회원012345');

interface Change {
  readonly actorType: string;
  readonly reason: string;
  readonly nextNicknameNormalized: string;
}

function fakeClient({
  written = 1,
  last = null as Change | null,
  live = TEMPORARY.normalized,
  originalOwner = null as string | null,
} = {}) {
  const fake = {
    userDisplayIdentity: {
      updateMany: vi.fn((_input: unknown) => Promise.resolve({ count: written })),
      findUniqueOrThrow: vi.fn(() => Promise.resolve({ nicknameNormalized: live })),
      findUnique: vi.fn(() => Promise.resolve(originalOwner && { userId: originalOwner })),
    },
    userDisplayIdentityNicknameChangeEvent: {
      create: vi.fn((_input: unknown) => Promise.resolve({ id: 'change-1' })),
      findFirst: vi.fn(() => Promise.resolve(last)),
      findUniqueOrThrow: vi.fn(() =>
        Promise.resolve({
          previousNickname: ORIGINAL.nickname,
          previousNicknameNormalized: ORIGINAL.normalized,
          nextNickname: TEMPORARY.nickname,
          nextNicknameNormalized: TEMPORARY.normalized,
        }),
      ),
    },
    accountChangeEvent: { create: vi.fn((_input: unknown) => Promise.resolve({ id: 'event-1' })) },
  };
  return { ...fake, tx: fake as unknown as MemberNicknameChangeClient };
}

const taken = () => Promise.reject(Object.assign(new Error('unique'), { code: 'P2002' }));

describe('parseNicknameValue', () => {
  it('서비스가 만든 닉네임도 회원이 정하는 닉네임과 같은 길이·글자 규칙을 지킬 때만 값을 준다', () => {
    expect(parseNicknameValue('회원012345')).toEqual({
      nickname: '회원012345',
      normalized: '회원012345',
    });
    for (const refused of ['회원0123456', '회', '012345', '회원abc', '회원-1234']) {
      expect([refused, parseNicknameValue(refused)]).toEqual([refused, null]);
    }
  });
});

describe('changeOwnNickname', () => {
  const change = (tx: MemberNicknameChangeClient) =>
    changeOwnNickname(tx, {
      userId: 'member-1',
      current: { ...ORIGINAL, nicknameChangedAt: CHANGED_AT },
      next: toNicknameValue('새닉네임'),
      now: NOW,
    });

  it('판정한 변경 시각의 닉네임만 바꾸고 회원의 변경 이력을 쓴다', async () => {
    const fake = fakeClient();
    await change(fake.tx);

    expect(fake.userDisplayIdentity.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', nicknameChangedAt: CHANGED_AT },
      data: { nickname: '새닉네임', nicknameNormalized: '새닉네임', nicknameChangedAt: NOW },
    });
    expect(fake.userDisplayIdentityNicknameChangeEvent.create.mock.calls).toEqual([
      [
        {
          data: {
            userId: 'member-1',
            source: 'USER_SELF',
            reason: 'USER_REQUEST',
            actorType: 'USER',
            actorId: 'member-1',
            previousNickname: 'NiceGuy',
            previousNicknameNormalized: 'niceguy',
            nextNickname: '새닉네임',
            nextNicknameNormalized: '새닉네임',
            changedAt: NOW,
          },
          select: { id: true },
        },
      ],
    ]);
    expect(fake.accountChangeEvent.create).not.toHaveBeenCalled();
  });

  it('그 사이 바뀐 닉네임은 바꾸지 않고 이력도 쓰지 않는다', async () => {
    const fake = fakeClient({ written: 0 });

    await expect(change(fake.tx)).rejects.toMatchObject({ code: 'NICKNAME_CHANGED' });
    expect(fake.userDisplayIdentityNicknameChangeEvent.create).not.toHaveBeenCalled();
  });

  it('다른 회원이 먼저 쓴 닉네임은 그렇다고 알린다', async () => {
    const fake = fakeClient();
    fake.userDisplayIdentity.updateMany.mockImplementation(taken);

    await expect(change(fake.tx)).rejects.toMatchObject({ code: 'NICKNAME_TAKEN' });
    expect(fake.userDisplayIdentityNicknameChangeEvent.create).not.toHaveBeenCalled();
  });

  it('다른 DB 오류는 그대로 넘긴다', async () => {
    const fake = fakeClient();
    const failure = new Error('connection lost');
    fake.userDisplayIdentity.updateMany.mockRejectedValue(failure);

    await expect(change(fake.tx)).rejects.toBe(failure);
  });
});

describe('enforceMemberNickname', () => {
  const enforce = (tx: MemberNicknameChangeClient, current = ORIGINAL) =>
    enforceMemberNickname(tx, {
      userId: 'member-1',
      nicknameChangeId: 'change-1',
      contentMeasureId: 'measure-1',
      operatorAuditEventId: 'audit-1',
      current,
      temporary: TEMPORARY,
      reason: 'REPORT_REVIEW',
      seasonProfileSnapshotUpdated: true,
      now: NOW,
    });

  it('임시 닉네임으로 바꾸고 30일 기다림을 풀며, 감사와 조치를 가리키는 이력을 쓴다', async () => {
    const fake = fakeClient();
    await enforce(fake.tx);

    expect(fake.userDisplayIdentity.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', nicknameNormalized: 'niceguy' },
      data: { nickname: '회원012345', nicknameNormalized: '회원012345', nicknameChangedAt: null },
    });
    // 행위자 칸은 비운다. 누가 했는지는 감사 기록만 안다.
    expect(fake.userDisplayIdentityNicknameChangeEvent.create.mock.calls).toEqual([
      [
        {
          data: {
            id: 'change-1',
            userId: 'member-1',
            source: 'POLICY_ENFORCEMENT',
            reason: 'REPORT_REVIEW',
            actorType: 'ADMIN',
            operatorAuditEventId: 'audit-1',
            contentMeasureId: 'measure-1',
            previousNickname: 'NiceGuy',
            previousNicknameNormalized: 'niceguy',
            nextNickname: '회원012345',
            nextNicknameNormalized: '회원012345',
            seasonProfileSnapshotUpdated: true,
            changedAt: NOW,
          },
          select: { id: true },
        },
      ],
    ]);
    expect(fake.accountChangeEvent.create.mock.calls).toEqual([
      [
        {
          data: {
            userId: 'member-1',
            type: 'NICKNAME_ENFORCED',
            actorType: 'ADMIN',
            operatorAuditEventId: 'audit-1',
            createdAt: NOW,
          },
          select: { id: true },
        },
      ],
    ]);
  });

  it('운영자가 준 임시 닉네임은 다시 바꾸지 않는다', async () => {
    const fake = fakeClient({
      last: {
        actorType: 'ADMIN',
        reason: 'REPORT_REVIEW',
        nextNicknameNormalized: TEMPORARY.normalized,
      },
    });

    await expect(enforce(fake.tx, TEMPORARY)).rejects.toMatchObject({ code: 'NICKNAME_TEMPORARY' });
    expect(fake.userDisplayIdentity.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['회원이 고른', { actorType: 'USER', reason: 'USER_REQUEST' }],
    ['복원으로 되돌린', { actorType: 'ADMIN', reason: 'ENFORCEMENT_LIFTED' }],
  ])('%s 닉네임은 다시 바꿀 수 있다', async (_name, last) => {
    const fake = fakeClient({ last: { ...last, nextNicknameNormalized: ORIGINAL.normalized } });

    await expect(enforce(fake.tx)).resolves.toBeUndefined();
  });

  it('다른 회원이 임시 닉네임을 먼저 쓰면 그렇다고 알린다', async () => {
    const fake = fakeClient();
    fake.userDisplayIdentity.updateMany.mockImplementation(taken);

    await expect(enforce(fake.tx)).rejects.toMatchObject({ code: 'NICKNAME_TAKEN' });
    expect(fake.accountChangeEvent.create).not.toHaveBeenCalled();
  });
});

describe('readNicknameRestoration', () => {
  it.each([
    ['아직 임시 닉네임이고 원래 것이 비었으면 되돌린다', {}, 'RESTORED', false],
    [
      '회원이 그 사이 닉네임을 골랐으면 그대로 둔다',
      { live: '고른이름' },
      'KEPT_MEMBER_CHOICE',
      false,
    ],
    [
      '다른 회원이 원래 닉네임을 쓰면 임시 닉네임을 둔다',
      { originalOwner: 'member-2' },
      'KEPT_ORIGINAL_TAKEN',
      true,
    ],
    [
      '둘 다면 회원이 고른 것을 먼저 말한다',
      { live: '고른이름', originalOwner: 'member-2' },
      'KEPT_MEMBER_CHOICE',
      true,
    ],
    [
      '회원이 원래 닉네임을 스스로 다시 골랐으면 회원이 고른 것이다',
      { live: ORIGINAL.normalized, originalOwner: 'member-1' },
      'KEPT_MEMBER_CHOICE',
      false,
    ],
  ] as const)('%s', async (_name, state, outcome, originalTaken) => {
    const { tx } = fakeClient(state);

    await expect(
      readNicknameRestoration(tx, { userId: 'member-1', nicknameChangeId: 'change-1' }),
    ).resolves.toEqual({ temporary: TEMPORARY, original: ORIGINAL, outcome, originalTaken });
  });
});

describe('restoreMemberNickname', () => {
  it('임시 닉네임일 때만 원래 닉네임으로 되돌리고 복원 이력을 쓴다', async () => {
    const fake = fakeClient();
    await restoreMemberNickname(fake.tx, {
      userId: 'member-1',
      contentMeasureId: 'measure-1',
      operatorAuditEventId: 'audit-2',
      temporary: TEMPORARY,
      original: ORIGINAL,
      seasonProfileSnapshotUpdated: false,
      now: NOW,
    });

    expect(fake.userDisplayIdentity.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', nicknameNormalized: TEMPORARY.normalized },
      data: { nickname: 'NiceGuy', nicknameNormalized: 'niceguy', nicknameChangedAt: null },
    });
    expect(fake.userDisplayIdentityNicknameChangeEvent.create.mock.calls).toMatchObject([
      [{ data: { reason: 'ENFORCEMENT_LIFTED', operatorAuditEventId: 'audit-2' } }],
    ]);
    expect(fake.accountChangeEvent.create.mock.calls).toMatchObject([
      [{ data: { type: 'NICKNAME_RESTORED', operatorAuditEventId: 'audit-2' } }],
    ]);
  });
});
