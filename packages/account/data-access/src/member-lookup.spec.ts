import { describe, expect, it, vi } from 'vitest';
import {
  findMemberIdByEmail,
  findMemberIdByNickname,
  type MemberLookupClient,
} from './member-lookup.js';

function client(options: { account?: string; identity?: string } = {}) {
  const account = vi.fn(() => Promise.resolve(options.account ? { id: options.account } : null));
  const identity = vi.fn(() =>
    Promise.resolve(options.identity ? { userId: options.identity } : null),
  );
  const tx = {
    userAccount: { findFirst: account },
    userDisplayIdentity: { findFirst: identity },
  } as unknown as MemberLookupClient;
  return { tx, account, identity };
}

describe('findMemberIdByEmail', () => {
  it('정규화한 메일과 같은 탈퇴하지 않은 회원만 묻고 id만 읽는다', async () => {
    const { tx, account } = client({ account: 'member-1' });
    await expect(findMemberIdByEmail(tx, '  Someone@School.TEST ')).resolves.toBe('member-1');
    expect(account).toHaveBeenCalledExactlyOnceWith({
      where: { emailNormalized: 'someone@school.test', deletedAt: null },
      select: { id: true },
    });
  });

  it('같은 메일이 없으면 null이다', async () => {
    await expect(findMemberIdByEmail(client().tx, 'a@school.test')).resolves.toBeNull();
  });
});

describe('findMemberIdByNickname', () => {
  it('가입 때와 같은 방식으로 정규화한 닉네임 전체로 탈퇴하지 않은 회원만 묻는다', async () => {
    const { tx, identity } = client({ identity: 'member-2' });
    await expect(findMemberIdByNickname(tx, ' Nick ')).resolves.toBe('member-2');
    expect(identity).toHaveBeenCalledExactlyOnceWith({
      where: { nicknameNormalized: 'nick', user: { deletedAt: null } },
      select: { userId: true },
    });
  });

  it('같은 닉네임이 없으면 null이다', async () => {
    await expect(findMemberIdByNickname(client().tx, 'nick')).resolves.toBeNull();
  });
});
