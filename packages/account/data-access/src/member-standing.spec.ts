import { describe, expect, it, vi } from 'vitest';
import { readMemberStanding } from './member-standing.js';

const NOW = new Date('2026-12-24T03:00:00.000Z');
const LATER = new Date('2026-12-31T03:00:00.000Z');

const ACCOUNT = {
  kind: 'MEMBER',
  status: 'ACTIVE',
  suspendedUntil: null as Date | null,
  deletedAt: null as Date | null,
  emailNormalized: 'member@school.test',
};

function read(change: Partial<Record<keyof typeof ACCOUNT, unknown>> | null = {}) {
  const findUnique = vi.fn(() => Promise.resolve(change && { ...ACCOUNT, ...change }));
  return readMemberStanding({ userAccount: { findUnique } } as never, 'member-1', NOW);
}

describe('readMemberStanding', () => {
  it('없는 계정은 null이다', async () => {
    await expect(read(null)).resolves.toBeNull();
  });

  it.each([
    ['이용 중', {}, false],
    ['끝이 없는 정지', { status: 'SUSPENDED' }, true],
    ['끝나지 않은 정지', { status: 'SUSPENDED', suspendedUntil: LATER }, true],
    // The job that ends suspensions has not reached the account yet, and the login already lets the member in.
    ['끝 시각에 닿은 정지', { status: 'SUSPENDED', suspendedUntil: NOW }, false],
    ['영구정지', { status: 'BANNED' }, true],
    ['정지된 채 탈퇴한 회원', { status: 'SUSPENDED', deletedAt: NOW }, false],
  ])('%s: 지금 제한됨 %s', async (_name, change, restricted) => {
    await expect(read(change)).resolves.toMatchObject({ restricted });
  });

  it('탈퇴한 회원의 정지 끝 시각은 내지 않는다', async () => {
    await expect(
      read({ status: 'SUSPENDED', suspendedUntil: LATER, deletedAt: NOW }),
    ).resolves.toMatchObject({ withdrawn: true, suspendedUntil: null });
  });

  it('우리가 만든 점검 계정을 회원과 가른다', async () => {
    await expect(read({ kind: 'SYNTHETIC_UNATTENDED' })).resolves.toMatchObject({
      synthetic: true,
    });
    await expect(read()).resolves.toMatchObject({ synthetic: false });
  });

  it('주소는 가입할 때처럼 대소문자와 앞뒤 빈칸을 빼고 견주고, 탈퇴한 회원의 것은 없다', async () => {
    const member = await read();
    expect(member?.ownsEmail(' Member@School.Test ')).toBe(true);
    expect(member?.ownsEmail('other@school.test')).toBe(false);
    const withdrawn = await read({ deletedAt: NOW });
    expect(withdrawn?.ownsEmail('member@school.test')).toBe(false);
  });
});
