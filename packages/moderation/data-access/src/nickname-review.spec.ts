import { describe, expect, it, vi } from 'vitest';
import {
  closeNicknameReviewAsEnforced,
  nicknameJudge,
  readNicknameTermList,
  reconcileNicknameReviews,
  type JudgedNickname,
  type NicknameReviewClient,
} from './nickname-review.js';

const NOW = new Date('2026-12-23T03:00:00.000Z');
const NAMED_AT = new Date('2026-12-01T00:00:00.000Z');
const BLOCKED = {
  id: 'blocked-1',
  normalizedTerm: '나쁜말',
  category: 'BLOCKED_TEXT',
  matchMode: 'INCLUDES',
  surface: 'ALL',
};
const RESERVED = {
  id: 'reserved-1',
  normalizedTerm: '운영자',
  category: 'RESERVED_NICKNAME',
  matchMode: 'INCLUDES',
  surface: 'NICKNAME',
};

type Row = typeof BLOCKED;
type Client = Parameters<typeof reconcileNicknameReviews>[0];

function client(rows: Row[], dismissed: object[] = []) {
  const terms = vi.fn(() => Promise.resolve(rows));
  const items = {
    findMany: vi.fn(() => Promise.resolve(dismissed)),
    updateMany: vi.fn(() => Promise.resolve({ count: 1 })),
  };
  const insert = vi.fn((_query: { values: unknown[] }) => Promise.resolve([]));
  const tx = {
    moderationTerm: { findMany: terms },
    nicknameReviewItem: items,
    $queryRawTyped: insert,
  };
  return { tx: tx as unknown as Client & NicknameReviewClient, terms, items, insert };
}

const member = (userId: string, nickname: string, synthetic = false): JudgedNickname => ({
  userId,
  nickname,
  identityUpdatedAt: NAMED_AT,
  synthetic,
});

describe('readNicknameTermList', () => {
  it('닉네임에 쓰는 항목만 읽고, 말·분류·방식·자리가 바뀌면 판이 달라진다', async () => {
    const { tx, terms } = client([BLOCKED]);
    const { version } = await readNicknameTermList(tx);
    expect(terms).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { isActive: true, surface: { in: ['ALL', 'NICKNAME'] } },
        orderBy: { id: 'asc' },
      }),
    );
    expect((await readNicknameTermList(client([{ ...BLOCKED }]).tx)).version).toBe(version);
    for (const rows of [
      [],
      [BLOCKED, RESERVED],
      [{ ...BLOCKED, normalizedTerm: '다른말' }],
      [{ ...BLOCKED, category: 'RESERVED_NICKNAME' }],
      [{ ...BLOCKED, matchMode: 'EXACT' }],
      [{ ...BLOCKED, surface: 'NICKNAME' }],
    ]) {
      expect((await readNicknameTermList(client(rows).tx)).version).not.toBe(version);
    }
  });
});

describe('nicknameJudge', () => {
  it('같은 닉네임이라도 합성 계정과 회원의 판정을 섞지 않는다', async () => {
    const judge = nicknameJudge(await readNicknameTermList(client([BLOCKED, RESERVED]).tx));
    const found = (synthetic: boolean) =>
      judge(member('member-1', '운영자나쁜말', synthetic)).map(({ id }) => id);
    for (let time = 0; time < 2; time += 1) {
      expect(found(false)).toEqual(['reserved-1', 'blocked-1']);
      expect(found(true)).toEqual(['blocked-1']);
    }
  });
});

describe('closeNicknameReviewAsEnforced', () => {
  it('그 회원의 열린 행만 운영자가 바꾼 것으로 닫고 감사 사건을 남긴다', async () => {
    const { tx, items } = client([]);
    await closeNicknameReviewAsEnforced(tx, {
      userId: 'member-1',
      operatorAuditEventId: 'audit-1',
      now: NOW,
    });
    expect(items.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'member-1', status: 'OPEN' },
      data: {
        status: 'ENFORCED',
        closedAt: NOW,
        operatorAuditEventId: 'audit-1',
        updatedAt: NOW,
      },
    });
  });
});

describe('reconcileNicknameReviews', () => {
  it('걸린 회원을 한 문장으로 열고, 걸리지 않는 열린 행만 닫는다', async () => {
    const { tx, items, insert } = client([BLOCKED]);
    const judge = nicknameJudge(await readNicknameTermList(tx));
    const members = [
      member('new-1', '참나쁜말'),
      member('new-2', '나쁜말'),
      member('open-1', '나쁜말둘'),
      member('fine-1', '고운말'),
    ];
    await expect(
      reconcileNicknameReviews(tx, members, judge, ['open-1', 'fine-1'], NOW),
    ).resolves.toEqual({ openedCount: 2, clearedCount: 1 });
    expect(insert).toHaveBeenCalledOnce();
    expect(insert.mock.calls[0]?.[0].values).toEqual([['new-1', 'new-2'], NOW]);
    expect(items.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: { in: ['fine-1'] }, status: 'OPEN' },
      data: { status: 'CLEARED', closedAt: NOW, updatedAt: NOW },
    });
  });

  it('바뀐 것이 없으면 아무것도 쓰지 않는다', async () => {
    const dismissed = {
      userId: 'seen-1',
      dismissedIdentityUpdatedAt: NAMED_AT,
      dismissedTermIds: ['blocked-1'],
    };
    const { tx, terms, items, insert } = client([BLOCKED], [dismissed]);
    const judge = nicknameJudge(await readNicknameTermList(tx));
    terms.mockResolvedValue([{ ...BLOCKED }]);
    await expect(
      reconcileNicknameReviews(tx, [member('seen-1', '나쁜말')], judge, [], NOW),
    ).resolves.toEqual({ openedCount: 0, clearedCount: 0 });
    expect(insert).not.toHaveBeenCalled();
    expect(items.updateMany).not.toHaveBeenCalled();
  });
});
