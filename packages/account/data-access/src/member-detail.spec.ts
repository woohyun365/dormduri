import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_EVENT_LIMIT,
  AUTH_EVENT_PERIOD_MS,
  MEMBER_CHANGE_LIMIT,
  readMemberDetail,
  type MemberDetailClient,
} from './member-detail.js';

const NOW = new Date('2026-12-22T03:00:00.000Z');
const CREATED = new Date('2026-12-10T00:00:00.000Z');
const LAST_LOGIN = new Date('2026-12-21T00:00:00.000Z');
const ACCOUNT = {
  id: 'member-1',
  kind: 'MEMBER',
  status: 'ACTIVE',
  suspendedUntil: null,
  createdAt: CREATED,
  deletedAt: null as Date | null,
  email: 'Member@school.test',
  emailNormalized: 'member@school.test',
  emailVerifiedAt: CREATED,
  displayIdentity: { nickname: 'Nick' } as { nickname: string } | null,
};

interface Rows {
  account?: typeof ACCOUNT | null;
  attempt?: { failureCount: number; lockedUntil: Date | null; lastFailedAt: Date | null } | null;
  hashes?: string[];
  events?: number;
  changes?: number;
}

function client(rows: Rows = {}) {
  const many = (count = 0) => Array.from({ length: count }, (_, index) => ({ id: `row-${index}` }));
  const authEvents = vi.fn(() => Promise.resolve(many(rows.events)));
  const hashes = vi.fn(() =>
    Promise.resolve((rows.hashes ?? []).map((emailHash) => ({ emailHash }))),
  );
  const attempt = vi.fn(() => Promise.resolve(rows.attempt ?? null));
  const changes = vi.fn((query: { take: number }) =>
    Promise.resolve(many(rows.changes).slice(0, query.take)),
  );
  const tx = {
    userAccount: {
      findUnique: vi.fn(() => Promise.resolve(rows.account === undefined ? ACCOUNT : rows.account)),
    },
    loginAttempt: { findUnique: attempt },
    authSecurityEvent: {
      findFirst: vi.fn(() => Promise.resolve({ createdAt: LAST_LOGIN })),
      findMany: authEvents,
      groupBy: hashes,
    },
    accountChangeEvent: { findMany: changes },
    userDisplayIdentityNicknameChangeEvent: { findMany: changes },
    userAcademicIdentityChangeEvent: { findMany: changes },
  } as unknown as MemberDetailClient;
  return { tx, attempt, authEvents, hashes, changes };
}

describe('readMemberDetail', () => {
  it('없는 id면 다른 table을 읽지 않고 null을 준다', async () => {
    const { tx, attempt, authEvents, hashes, changes } = client({ account: null });
    await expect(readMemberDetail(tx, 'nobody', NOW)).resolves.toBeNull();
    for (const read of [attempt, authEvents, hashes, changes]) expect(read).not.toHaveBeenCalled();
  });

  it('탈퇴 회원은 이력을 읽지 않고 id·종류·상태·시각만 준다', async () => {
    const { tx, attempt, authEvents, hashes, changes } = client({
      account: { ...ACCOUNT, deletedAt: NOW },
    });
    const none = { items: [], truncated: false };
    await expect(readMemberDetail(tx, 'member-1', NOW)).resolves.toEqual({
      user: {
        id: 'member-1',
        kind: 'MEMBER',
        status: 'ACTIVE',
        suspendedUntil: null,
        createdAt: CREATED,
        withdrawnAt: NOW,
        email: null,
        emailVerifiedAt: null,
        nickname: null,
        lastLoginAt: null,
      },
      login: null,
      authEvents: none,
      accountChanges: none,
      nicknameChanges: none,
      academicChanges: none,
    });
    for (const read of [attempt, authEvents, hashes, changes]) expect(read).not.toHaveBeenCalled();
  });

  it('메일·닉네임·최근 로그인을 주고, 실패 기록이 없으면 로그인 칸은 null이다', async () => {
    const detail = await readMemberDetail(client().tx, 'member-1', NOW);
    expect(detail?.user).toMatchObject({
      email: 'Member@school.test',
      nickname: 'Nick',
      withdrawnAt: null,
      lastLoginAt: LAST_LOGIN,
    });
    expect(detail?.login).toBeNull();

    const nameless = client({ account: { ...ACCOUNT, displayIdentity: null } });
    expect((await readMemberDetail(nameless.tx, 'member-1', NOW))?.user.nickname).toBeNull();
  });

  it('남은 잠금 시간은 초로 올리고, 지났거나 잠기지 않았으면 0이다', async () => {
    const remaining = async (lockedUntil: Date | null) =>
      (
        await readMemberDetail(
          client({ attempt: { failureCount: 5, lockedUntil, lastFailedAt: NOW } }).tx,
          'member-1',
          NOW,
        )
      )?.login?.lockRemainingSeconds;
    expect(await remaining(new Date(NOW.getTime() + 1))).toBe(1);
    expect(await remaining(new Date(NOW.getTime() + 60_000))).toBe(60);
    expect(await remaining(NOW)).toBe(0);
    expect(await remaining(new Date(NOW.getTime() - 60_000))).toBe(0);
    expect(await remaining(null)).toBe(0);
  });

  it('인증 사건은 30일 안에서 회원 id, 또는 그 회원 로그인의 메일 hash이고 회원 없는 가입 뒤 사건으로 찾는다', async () => {
    const { tx, authEvents, hashes } = client({ hashes: ['v1:aa', 'v0:bb'] });
    await readMemberDetail(tx, 'member-1', NOW);
    // One row per address, not one per login.
    expect(hashes).toHaveBeenCalledExactlyOnceWith({
      by: ['emailHash'],
      where: {
        targetUserId: 'member-1',
        type: { in: ['ACCOUNT_SIGNUP_SUCCEEDED', 'LOGIN_SUCCESS'] },
        emailHash: { not: null },
      },
    });
    expect(authEvents).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          createdAt: { gte: new Date(NOW.getTime() - AUTH_EVENT_PERIOD_MS) },
          OR: [
            { targetUserId: 'member-1' },
            {
              targetUserId: null,
              emailHash: { in: ['v1:aa', 'v0:bb'] },
              createdAt: { gte: CREATED },
            },
          ],
        },
      }),
    );
  });

  it('상한까지는 그대로, 하나라도 넘으면 상한만 주고 잘렸다고 알린다', async () => {
    const atLimit = await readMemberDetail(
      client({ events: AUTH_EVENT_LIMIT, changes: MEMBER_CHANGE_LIMIT }).tx,
      'member-1',
      NOW,
    );
    expect(atLimit?.authEvents.items).toHaveLength(AUTH_EVENT_LIMIT);
    expect(atLimit?.authEvents.truncated).toBe(false);
    expect(atLimit?.accountChanges.truncated).toBe(false);

    const past = await readMemberDetail(
      client({ events: AUTH_EVENT_LIMIT + 1, changes: MEMBER_CHANGE_LIMIT + 1 }).tx,
      'member-1',
      NOW,
    );
    expect(past?.authEvents.items).toHaveLength(AUTH_EVENT_LIMIT);
    expect(past?.authEvents.truncated).toBe(true);
    for (const list of [past?.accountChanges, past?.nicknameChanges, past?.academicChanges]) {
      expect(list?.items).toHaveLength(MEMBER_CHANGE_LIMIT);
      expect(list?.truncated).toBe(true);
    }
  });
});
