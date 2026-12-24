import { describe, expect, it, vi } from 'vitest';
import {
  readMemberNicknamePage,
  readMemberNicknames,
  type MemberNicknameClient,
} from './member-nicknames.js';

const UPDATED_AT = new Date('2026-12-23T00:00:00.000Z');
const SELECT = {
  userId: true,
  nickname: true,
  updatedAt: true,
  user: { select: { kind: true } },
};

function client() {
  const findMany = vi.fn((query: { where: { userId?: { in?: string[] } } }) =>
    Promise.resolve(
      (query.where.userId?.in ?? ['member-1', 'check-1']).map((userId) => ({
        userId,
        nickname: `${userId} 닉네임`,
        updatedAt: UPDATED_AT,
        user: { kind: userId.startsWith('check') ? 'SYNTHETIC' : 'MEMBER' },
      })),
    ),
  );
  return { tx: { userDisplayIdentity: { findMany } } as unknown as MemberNicknameClient, findMany };
}

describe('readMemberNicknamePage', () => {
  it('탈퇴하지 않은 회원을 id 차례로 정한 수만큼 읽고 합성 계정을 가린다', async () => {
    const { tx, findMany } = client();
    await expect(readMemberNicknamePage(tx, null, 2)).resolves.toEqual([
      {
        userId: 'member-1',
        nickname: 'member-1 닉네임',
        identityUpdatedAt: UPDATED_AT,
        synthetic: false,
      },
      {
        userId: 'check-1',
        nickname: 'check-1 닉네임',
        identityUpdatedAt: UPDATED_AT,
        synthetic: true,
      },
    ]);
    expect(findMany).toHaveBeenCalledExactlyOnceWith({
      where: { user: { deletedAt: null } },
      orderBy: { userId: 'asc' },
      take: 2,
      select: SELECT,
    });
  });

  it('다음 쪽은 앞 쪽의 마지막 id 뒤에서 시작한다', async () => {
    const { tx, findMany } = client();
    await readMemberNicknamePage(tx, 'member-1', 2);
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { user: { deletedAt: null }, userId: { gt: 'member-1' } },
      }),
    );
  });
});

describe('readMemberNicknames', () => {
  it('정한 회원이 없으면 묻지 않는다', async () => {
    const { tx, findMany } = client();
    await expect(readMemberNicknames(tx, [])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('한 조회에 담을 수보다 많아도 나눠 모두 읽는다', async () => {
    const { tx, findMany } = client();
    const ids = Array.from({ length: 5_001 }, (_, index) => `member-${index}`);
    const members = await readMemberNicknames(tx, ids);
    expect(members.map(({ userId }) => userId)).toEqual(ids);
    expect(findMany).toHaveBeenCalledTimes(2);
    expect(findMany).toHaveBeenLastCalledWith({
      where: { userId: { in: ['member-5000'] }, user: { deletedAt: null } },
      select: SELECT,
    });
  });
});
