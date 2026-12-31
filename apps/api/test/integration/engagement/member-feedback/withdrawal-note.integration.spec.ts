import { Logger } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeepWithdrawalNoteCommand } from '#engagement/member-feedback/commands/keep-withdrawal-note.command.js';
import { WithdrawalNoteCollection } from '#engagement/member-feedback/withdrawal-note/withdrawal-note-collection.service.js';
import { WITHDRAWAL_NOTE_POLICY_ROW } from '#engagement/member-feedback/withdrawal-note/withdrawal-note-policy-row.js';
import { formatKstDate } from '#platform/time/kst-date.js';
import {
  emailOf,
  useAccountRejoinFixture,
} from '../../user/account-lifecycle/account-rejoin.fixture.js';
import { seedPrivacyPolicy } from '../product-metrics/product-metrics.fixture.js';

// What members write while withdrawing is kept with its period only (data-retention.md DR-R31), and only while the
// privacy policy in effect says so (account.md AC-R23).
vi.mock('#compliance/retention/account-carryovers/withdrawal-records-effective-at.js', () => ({
  leavesWithdrawalRecords: () => true,
}));

const NOTE = '직접 쓴 글 표본';

describe('Withdrawal notes', () => {
  const fixture = useAccountRejoinFixture('withdrawal_note');

  beforeEach(() => {
    // The answer is kept for a minute, which is longer than a case.
    Object.assign(collection(), { answer: null });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const collection = () => fixture.suite.app.get(WithdrawalNoteCollection, { strict: false });
  const keeper = () => fixture.suite.app.get(KeepWithdrawalNoteCommand, { strict: false });
  const notes = () => fixture.admin.memberFeedbackNote.findMany();
  const counts = () => fixture.admin.memberFeedbackCount.findMany();

  async function publishPolicy(rows: readonly string[] = [WITHDRAWAL_NOTE_POLICY_ROW]) {
    const now = await fixture.suite.prisma.getDatabaseNow();
    await seedPrivacyPolicy(fixture.admin, {
      effectiveDate: formatKstDate(now),
      rows,
      noticeClass: 'GENERAL',
    });
  }

  async function readForm(userId: string) {
    const token = await fixture.accessToken(userId, emailOf(userId));
    return request(fixture.auth.server())
      .get('/api/users/me/delete')
      .set('Authorization', `Bearer ${token}`);
  }

  async function expectWithdrawn(userId: string) {
    expect(
      await fixture.suite.prisma.userAccount.count({
        where: { id: userId, deletedAt: { not: null } },
      }),
    ).toBe(1);
  }

  it('시행 중인 처리방침이 적고 있으면 칸을 열고 글을 기간과 글만으로 남긴다', async () => {
    await publishPolicy();
    await fixture.seedMember('leaving');

    expect((await readForm('leaving')).body).toEqual({ takesNote: true });
    await fixture.withdraw('leaving', { reason: 'OTHER', note: ` ${NOTE} ` });

    await vi.waitFor(async () => expect(await notes()).toHaveLength(1));
    const period = await fixture.admin.memberFeedbackPeriod.findFirstOrThrow();
    expect(await notes()).toEqual([
      { id: expect.any(String) as string, periodId: period.id, body: NOTE },
    ]);
    expect(await counts()).toMatchObject([{ choice: 'OTHER', count: 1 }]);
  });

  it('처리방침이 적고 있지 않으면 칸을 닫고, 온 글은 버리고 건수만 센다', async () => {
    await publishPolicy([]);
    await fixture.seedMember('leaving');
    const kept = vi.spyOn(keeper(), 'execute');

    expect((await readForm('leaving')).body).toEqual({ takesNote: false });
    await fixture.withdraw('leaving', { reason: 'OTHER', note: NOTE });

    await vi.waitFor(() => expect(kept).toHaveBeenCalledOnce());
    await kept.mock.results[0]?.value;
    expect(await notes()).toEqual([]);
    expect(await counts()).toMatchObject([{ choice: 'OTHER', count: 1 }]);
  });

  it.each([
    ['글 없이', {}],
    ['빈칸뿐인 글로', { note: '  \n' }],
  ])('%s 고른 그 밖의 이유는 건수만 센다', async (_, written) => {
    await publishPolicy();
    await fixture.seedMember('leaving');
    const kept = vi.spyOn(keeper(), 'execute');

    await fixture.withdraw('leaving', { reason: 'OTHER', ...written });

    expect(kept).not.toHaveBeenCalled();
    expect(await counts()).toMatchObject([{ choice: 'OTHER', count: 1 }]);
  });

  it('글을 남기지 못해도 탈퇴와 건수는 그대로이고 log에 글과 회원이 없다', async () => {
    await publishPolicy();
    await fixture.seedMember('leaving');
    vi.spyOn(keeper(), 'execute').mockRejectedValue(new TypeError(`${NOTE} of leaving`));
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await fixture.withdraw('leaving', { reason: 'OTHER', note: NOTE });

    await vi.waitFor(() =>
      expect(logged.mock.calls).toEqual([['withdrawal note was not kept: TypeError']]),
    );
    await expectWithdrawn('leaving');
    expect(await counts()).toMatchObject([{ choice: 'OTHER', count: 1 }]);
  });

  it('글을 남기는 일이 끝나지 않아도 탈퇴의 답을 기다리게 하지 않는다', async () => {
    await publishPolicy();
    await fixture.seedMember('leaving');
    let finish = () => {};
    const stuck = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(keeper(), 'execute').mockReturnValue(stuck);

    await fixture.withdraw('leaving', { reason: 'OTHER', note: NOTE });

    await expectWithdrawn('leaving');
    finish();
  });

  it('기간의 마지막 날에서 1년이 지난 글만 지우고 건수와 기간은 남긴다', async () => {
    const now = new Date('2028-03-01T03:00:00.000Z');
    const period = (id: string, startsOn: string, endsOn: string) => ({
      id,
      survey: 'WITHDRAWAL',
      question: 'REASON',
      startsOn: new Date(`${startsOn}T00:00:00.000Z`),
      endsOn: new Date(`${endsOn}T00:00:00.000Z`),
    });
    // 2028 is a leap year: 365 days before the sweep is 2027-03-02.
    await fixture.admin.memberFeedbackPeriod.createMany({
      data: [
        period('due', '2027-02-01', '2027-03-01'),
        period('last-day', '2027-03-02', '2027-03-02'),
      ],
    });
    await fixture.admin.memberFeedbackCount.createMany({
      data: ['due', 'last-day'].map((periodId) => ({ periodId, choice: 'OTHER', count: 10 })),
    });
    await fixture.admin.memberFeedbackNote.createMany({
      data: ['due', 'due', 'last-day'].map((periodId) => ({ periodId, body: NOTE })),
    });

    const sweep = await fixture.sweep(now);

    expect(sweep.results['member-feedback-note']).toMatchObject({ disposedCount: 2 });
    expect((await notes()).map(({ periodId }) => periodId)).toEqual(['last-day']);
    expect(await counts()).toHaveLength(2);
    expect(
      await fixture.admin.dataDisposalRecord.findMany({
        where: { task: 'member-feedback-note' },
        select: { deletedCount: true },
      }),
    ).toEqual([{ deletedCount: 2 }]);
  });
});
