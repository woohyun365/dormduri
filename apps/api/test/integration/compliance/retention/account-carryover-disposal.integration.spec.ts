import { beforeEach, describe, expect, it, vi } from 'vitest';
import { disposeEndedAccountCarryoversTx } from '#compliance/retention/account-carryovers/account-carryover.repository.js';
import {
  DAY_MS,
  useAccountRejoinFixture,
} from '../../user/account-lifecycle/account-rejoin.fixture.js';

// A withdrawn account and the account signed up again stay linked while there is something to carry, three years at most
// (data-retention.md DR-R27). The withdrawal asks the owners of the records and the disposal reads the tables, so every
// case below goes through both.
vi.mock('#compliance/retention/account-carryovers/withdrawal-records-effective-at.js', () => ({
  leavesWithdrawalRecords: () => true,
}));

const MEMBER = 'leaving';
const OTHER = 'other';

describe('Account carryover disposal', () => {
  const fixture = useAccountRejoinFixture('account_carryover_disposal');

  beforeEach(async () => {
    await fixture.seedMember(MEMBER);
    await fixture.seedMember(OTHER);
  });

  async function seedCarryover(input: { keepForDays?: number } = {}) {
    const now = await fixture.suite.prisma.getDatabaseNow();
    await fixture.admin.accountCarryover.create({
      data: {
        emailHash: 'hash',
        hmacKeyVersion: 'v1',
        withdrawnUserId: MEMBER,
        keepUntil: new Date(now.getTime() + (input.keepForDays ?? 365) * DAY_MS),
      },
    });
  }

  it.each<{ name: string; seed: () => Promise<unknown> }>([
    { name: '경고', seed: () => fixture.seedSanction(MEMBER, 'WARNING') },
    {
      name: '3년 안에 만든 끝난 정지',
      seed: () =>
        fixture.seedSanction(MEMBER, 'SUSPENSION', { madeDaysAgo: 1_000, endsInDays: -900 }),
    },
    { name: '가린 글', seed: () => fixture.seedContentMeasure(MEMBER) },
    { name: '열린 신고', seed: () => fixture.seedOpenReport(MEMBER) },
    { name: '다른 회원이 건 차단', seed: () => fixture.seedBlock(OTHER, MEMBER) },
    {
      name: '오늘 끝나는 시즌의 철회',
      seed: async () => {
        await fixture.seedSeason('season', { endsInDays: 0 });
        await fixture.seedSeasonWithdrawal(MEMBER, 'season');
      },
    },
  ])('$name: 탈퇴할 때 행이 생기고 정리 작업이 남긴다', async ({ seed }) => {
    await seed();
    await fixture.withdraw(MEMBER);
    expect(await fixture.carryovers()).toHaveLength(1);

    await fixture.sweep();

    expect(await fixture.carryovers()).toHaveLength(1);
  });

  it.each<{ name: string; seed: () => Promise<unknown> }>([
    { name: '기록 없음', seed: () => Promise.resolve() },
    { name: '안내', seed: () => fixture.seedSanction(MEMBER, 'FEEDBACK') },
    { name: '취소한 경고', seed: () => fixture.seedSanction(MEMBER, 'WARNING', { revoked: true }) },
    {
      name: '3년이 지난 경고',
      seed: () => fixture.seedSanction(MEMBER, 'WARNING', { madeDaysAgo: 365 * 3 + 1 }),
    },
    { name: '복원한 글', seed: () => fixture.seedContentMeasure(MEMBER, { restored: true }) },
    {
      name: '끝난 신고',
      seed: async () => fixture.closeReport((await fixture.seedOpenReport(MEMBER)).id, 'NO_ACTION'),
    },
    { name: '본인이 건 차단', seed: () => fixture.seedBlock(MEMBER, OTHER) },
    {
      name: '푼 차단',
      seed: async () => {
        const block = await fixture.seedBlock(OTHER, MEMBER);
        await fixture.suite.prisma.userBlock.update({
          where: { id: block.id },
          data: { unblockedAt: await fixture.suite.prisma.getDatabaseNow() },
        });
      },
    },
    {
      name: '탈퇴한 회원이 건 차단',
      seed: async () => {
        await fixture.seedBlock(OTHER, MEMBER);
        await fixture.withdraw(OTHER);
      },
    },
    {
      name: '이어받은 차단',
      seed: async () => {
        await fixture.seedMember('before');
        const block = await fixture.seedBlock(OTHER, 'before');
        await fixture.suite.prisma.userBlock.create({
          data: { blockerUserId: OTHER, blockedUserId: MEMBER, carriedFromBlockId: block.id },
        });
      },
    },
    {
      name: '어제 끝난 시즌의 철회',
      seed: async () => {
        await fixture.seedSeason('season', { endsInDays: -1 });
        await fixture.seedSeasonWithdrawal(MEMBER, 'season');
      },
    },
  ])('$name: 탈퇴할 때 행이 생기지 않고 남아 있던 행도 지운다', async ({ seed }) => {
    await seed();
    await fixture.withdraw(MEMBER);
    expect(await fixture.carryovers()).toEqual([]);
    await seedCarryover();

    const sweep = await fixture.sweep();

    expect(sweep.results['account-carryover']).toMatchObject({ disposedCount: 1 });
    expect(await fixture.carryovers()).toEqual([]);
    expect(
      await fixture.admin.dataDisposalRecord.findMany({
        where: { task: 'account-carryover' },
        select: { deletedCount: true, batchCount: true },
      }),
    ).toEqual([{ deletedCount: 1, batchCount: 1 }]);
  });

  it('탈퇴 후 3년이 지난 행은 이을 것이 남아 있어도 지운다', async () => {
    await fixture.seedBlock(OTHER, MEMBER);
    await fixture.withdraw(MEMBER);
    await fixture.admin.accountCarryover.updateMany({
      data: { keepUntil: await fixture.suite.prisma.getDatabaseNow() },
    });

    const sweep = await fixture.sweep();

    expect(sweep.results['account-carryover']).toMatchObject({ disposedCount: 1 });
    expect(await fixture.carryovers()).toEqual([]);
  });

  it('두 계정을 잇는 행이 남은 탈퇴 계정은 3년이 지나도 지우지 않고, 그 행이 끝나면 지운다', async () => {
    const now = await fixture.suite.prisma.getDatabaseNow();
    await fixture.admin.userAccount.create({
      data: {
        id: 'long-gone',
        email: 'long-gone@deleted.invalid',
        emailNormalized: 'long-gone@deleted.invalid',
        deletedAt: new Date(now.getTime() - (365 * 3 + 1) * DAY_MS),
      },
    });
    await fixture.seedBlock(OTHER, 'long-gone');
    await fixture.admin.accountCarryover.create({
      data: {
        emailHash: 'hash',
        hmacKeyVersion: 'v1',
        withdrawnUserId: 'long-gone',
        keepUntil: new Date(now.getTime() + DAY_MS),
      },
    });
    const accounts = () => fixture.suite.prisma.userAccount.count({ where: { id: 'long-gone' } });

    // The link is judged before the block goes, so this run keeps the account for the link alone.
    await fixture.sweep();
    expect(await fixture.suite.prisma.userBlock.count()).toBe(0);
    expect(await fixture.carryovers()).toHaveLength(1);
    expect(await accounts()).toBe(1);

    await fixture.sweep();
    expect(await fixture.carryovers()).toEqual([]);
    expect(await accounts()).toBe(0);
  });

  it('한 회원만 정리할 때는 다른 회원의 행을 건드리지 않는다', async () => {
    await seedCarryover();
    await fixture.admin.accountCarryover.create({
      data: {
        emailHash: 'other-hash',
        hmacKeyVersion: 'v1',
        withdrawnUserId: OTHER,
        keepUntil: new Date(Date.now() + DAY_MS),
      },
    });
    const report = await fixture.seedOpenReport(MEMBER);
    await fixture.closeReport(report.id, 'NO_ACTION');
    await disposeEndedAccountCarryoversTx(fixture.admin, {
      now: await fixture.suite.prisma.getDatabaseNow(),
      limit: 10,
      withdrawnUserId: MEMBER,
    });

    expect(await fixture.carryovers()).toMatchObject([{ withdrawnUserId: OTHER }]);
  });
});
