import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountDeletionReason } from '@repo/account-contract';
import { CountFeedbackAnswerCommand } from '#engagement/member-feedback/commands/count-feedback-answer.command.js';
import { RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { AccountDeletionService } from '#user/account-lifecycle/account-deletion/account-deletion.service.js';
import {
  DAY_MS,
  useAccountRejoinFixture,
} from '../../user/account-lifecycle/account-rejoin.fixture.js';

// Withdrawal reasons are kept as counts per period only (data-retention.md DR-R28).
const effective = vi.hoisted(() => ({ at: new Date(0) }));
vi.mock('#compliance/retention/account-carryovers/withdrawal-records-effective-at.js', () => ({
  leavesWithdrawalRecords: (withdrawnAt: Date) => withdrawnAt.getTime() >= effective.at.getTime(),
}));

describe('Withdrawal reason counts', () => {
  const fixture = useAccountRejoinFixture('withdrawal_reason');

  beforeEach(() => {
    effective.at = new Date(0);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function periods() {
    const rows = await fixture.admin.memberFeedbackPeriod.findMany({
      orderBy: { startsOn: 'asc' },
      include: { counts: { orderBy: { choice: 'asc' } } },
    });
    return rows.map(({ startsOn, endsOn, counts }) => ({
      from: startsOn.toISOString().slice(0, 10),
      to: endsOn.toISOString().slice(0, 10),
      counts: Object.fromEntries(counts.map(({ choice, count }) => [choice, count])),
    }));
  }

  /** Counts answers as if the database clock read `at`. */
  async function answerAt(at: string, times = 1, choice: AccountDeletionReason = 'OTHER') {
    const clock = vi.spyOn(fixture.suite.prisma, 'getDatabaseNow').mockResolvedValue(new Date(at));
    const command = fixture.suite.app.get(CountFeedbackAnswerCommand, { strict: false });
    for (let index = 0; index < times; index += 1) {
      await command.execute({ survey: 'WITHDRAWAL', question: 'REASON', choice });
    }
    clock.mockRestore();
  }

  it('이유를 고르고 탈퇴하면 그 이유의 건수가 1이다', async () => {
    await fixture.seedMember('leaving');

    await fixture.withdraw('leaving', { reason: 'HARD_TO_USE' });

    expect((await periods()).map(({ counts }) => counts)).toEqual([{ HARD_TO_USE: 1 }]);
    expect(await fixture.admin.memberFeedbackPeriod.findFirst()).toMatchObject({
      survey: 'WITHDRAWAL',
      question: 'REASON',
    });
  });

  it('고르지 않은 탈퇴도 고르지 않음으로 센다', async () => {
    await fixture.seedMember('first');
    await fixture.seedMember('second');

    await fixture.withdraw('first');
    await fixture.withdraw('second');

    expect((await periods()).map(({ counts }) => counts)).toEqual([{ NOT_CHOSEN: 2 }]);
  });

  it('시행 시각보다 앞선 탈퇴는 이유를 골라도 세지 않는다', async () => {
    effective.at = new Date((await fixture.suite.prisma.getDatabaseNow()).getTime() + DAY_MS);
    await fixture.seedMember('leaving');

    await fixture.withdraw('leaving', { reason: 'HARD_TO_USE' });

    expect(await periods()).toEqual([]);
  });

  it('운영자가 실행한 탈퇴와 복원 뒤 다시 적용한 탈퇴는 세지 않는다', async () => {
    await fixture.seedMember('restricted');
    await fixture.seedMember('restored');
    const now = await fixture.suite.prisma.getDatabaseNow();
    const deletion = fixture.suite.app.get(AccountDeletionService, { strict: false });

    await fixture.suite.app.get(RetentionWorkerPrismaService).runSerializableTransaction((tx) =>
      deletion.withdrawByOperatorTx(tx, {
        userId: 'restricted',
        withdrawnAt: now,
        operatorAuditEventId: 'audit-1',
      }),
    );
    await expect(deletion.replayAccountDeletion('restored', { deletedAt: now })).resolves.toBe(
      'deleted',
    );

    expect(await fixture.suite.prisma.userAccount.count({ where: { deletedAt: null } })).toBe(0);
    expect(await periods()).toEqual([]);
  });

  it('건수를 쓰지 못해도 탈퇴는 성공하고 log에 고른 이유와 회원이 없다', async () => {
    await fixture.seedMember('leaving');
    vi.spyOn(
      fixture.suite.app.get(CountFeedbackAnswerCommand, { strict: false }),
      'execute',
    ).mockRejectedValue(new TypeError('choice HARD_TO_USE of leaving'));
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await fixture.withdraw('leaving', { reason: 'HARD_TO_USE' });

    expect(
      await fixture.suite.prisma.userAccount.count({
        where: { id: 'leaving', deletedAt: { not: null } },
      }),
    ).toBe(1);
    expect(logged.mock.calls).toEqual([['withdrawal reason was not counted: TypeError']]);
    expect(await periods()).toEqual([]);
  });

  it('기간은 한국 시각의 달이다', async () => {
    await answerAt('2027-01-31T14:59:59.000Z');
    expect(await periods()).toEqual([
      { from: '2027-01-01', to: '2027-01-31', counts: { OTHER: 1 } },
    ]);
    // Midnight in Korea: the next month, and the first period is too small to have closed.
    await answerAt('2027-01-31T15:00:00.000Z');
    expect(await periods()).toEqual([
      { from: '2027-01-01', to: '2027-02-28', counts: { OTHER: 2 } },
    ]);
  });

  it('10건이 안 된 채 끝난 기간은 다음 답이 늘려 쓰고, 10건이 된 채 끝난 기간은 바뀌지 않는다', async () => {
    await answerAt('2027-01-10T00:00:00.000Z', 9);
    // Nothing for two months: the period goes on to the month of the answer.
    await answerAt('2027-04-10T00:00:00.000Z', 1, 'HARD_TO_USE');
    const closed = { from: '2027-01-01', to: '2027-04-30', counts: { HARD_TO_USE: 1, OTHER: 9 } };
    expect(await periods()).toEqual([closed]);

    await answerAt('2027-05-01T00:00:00.000Z');
    expect(await periods()).toEqual([
      closed,
      { from: '2027-05-01', to: '2027-05-31', counts: { OTHER: 1 } },
    ]);
  });

  it('같은 달의 첫 답이 동시에 와도 기간은 하나이고 모두 센다', async () => {
    const command = fixture.suite.app.get(CountFeedbackAnswerCommand, { strict: false });

    await Promise.all(
      ['OTHER', 'OTHER', 'HARD_TO_USE'].map((choice) =>
        command.execute({ survey: 'WITHDRAWAL', question: 'REASON', choice }),
      ),
    );

    expect((await periods()).map(({ counts }) => counts)).toEqual([{ HARD_TO_USE: 1, OTHER: 2 }]);
  });

  it('마지막 날에서 3년이 지난 기간만 건수와 함께 지우고 파기 기록을 남긴다', async () => {
    const now = new Date('2030-03-01T03:00:00.000Z');
    const period = (id: string, startsOn: string, endsOn: string) => ({
      id,
      survey: 'WITHDRAWAL',
      question: 'REASON',
      startsOn: new Date(`${startsOn}T00:00:00.000Z`),
      endsOn: new Date(`${endsOn}T00:00:00.000Z`),
    });
    await fixture.admin.memberFeedbackPeriod.createMany({
      data: [
        period('due', '2027-01-01', '2027-02-28'),
        period('last-day', '2027-03-01', '2027-03-02'),
      ],
    });
    await fixture.admin.memberFeedbackCount.createMany({
      data: ['due', 'last-day'].map((periodId) => ({ periodId, choice: 'OTHER', count: 10 })),
    });

    const sweep = await fixture.sweep(now);

    expect(sweep.results['member-feedback']).toMatchObject({ disposedCount: 1 });
    expect(await periods()).toEqual([
      { from: '2027-03-01', to: '2027-03-02', counts: { OTHER: 10 } },
    ]);
    expect(await fixture.admin.memberFeedbackCount.count()).toBe(1);
    expect(
      await fixture.admin.dataDisposalRecord.findMany({
        where: { task: 'member-feedback' },
        select: { deletedCount: true },
      }),
    ).toEqual([{ deletedCount: 1 }]);
  });
});
