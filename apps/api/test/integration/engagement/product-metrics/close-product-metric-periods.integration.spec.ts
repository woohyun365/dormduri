import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { CloseProductMetricPeriodsCommand } from '#engagement/product-metrics/closing/close-product-metric-periods.command.js';
import { toDateColumn, toKstStartMs } from '#platform/time/kst-date.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  countsOf,
  kst,
  periodsOf,
  seedPrivacyPolicy,
  seedPromotionLink,
  seedSeen,
  seedSignedUpMember,
  seedWithdrawal,
  setDatabaseClock,
  type SeedMemberInput,
} from './product-metrics.fixture.js';

// The policy is in effect from Friday 2027-01-01, so the first whole week starts on Monday 2027-01-04.
const SINCE = '2027-01-01';
const WEEK_0 = '2027-01-04';
const WEEK_1 = '2027-01-11';
const WEEK_2 = '2027-01-18';
const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';

describe('Closing product metric periods', () => {
  const suite = useIntegrationTestSuite('product_metric_periods');
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });
  afterAll(() => admin.$disconnect());
  beforeEach(async () => {
    await admin.campusMaster.createMany({
      data: [
        { code: 'CHUNCHEON', nameKo: '춘천캠퍼스', isOperated: true, sortOrder: 1 },
        { code: 'SAMCHEOK', nameKo: '삼척캠퍼스', isOperated: true, sortOrder: 2 },
      ],
    });
    await seedPrivacyPolicy(admin, { effectiveDate: SINCE });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const command = () => suite.app.get(CloseProductMetricPeriodsCommand, { strict: false });

  /** Runs the count as the daily job does, with every clock at `now`. */
  function closeAt(now: Date) {
    setDatabaseClock(suite, now);
    return command().execute(now);
  }
  const member = (id: string, input: SeedMemberInput) => seedSignedUpMember(admin, id, input);
  const seen = (id: string, ...at: Date[]) =>
    Promise.all(at.map((time) => seedSeen(admin, id, time)));

  /** Stayed counts of a cohort, such as `{ 'CHANNEL SEARCH': [2, 1] }`: the members at first and those who came back. */
  async function cohortOf(week: string, cohort: string) {
    const rows = await admin.productMetricCohort.findMany({
      where: { startsOn: toDateColumn(week), cohort },
    });
    return Object.fromEntries(
      rows.map((row) => [`${row.axis} ${row.value}`, [row.initialCount, row.stayedCount]]),
    );
  }
  const weeksLaterOf = async (week: string, cohort: string) =>
    (
      await admin.productMetricCohort.findFirstOrThrow({
        where: { startsOn: toDateColumn(week), cohort },
      })
    ).weeksLater;

  async function seedSeason(id: string, input: { matchingStartsOn: string; endsOn: string }) {
    await admin.season.create({
      data: {
        id,
        campusCode: 'CHUNCHEON',
        academicYear: 2027,
        semester: 1,
        name: id,
        preparationStartDate: toDateColumn('2026-12-20'),
        matchingStartDate: toDateColumn(input.matchingStartsOn),
        seasonEndDate: toDateColumn(input.endsOn),
      },
    });
  }
  const participate = (
    seasonId: string,
    userId: string,
    registeredAt: Date | null,
    withdrawnAt?: Date,
  ) =>
    admin.seasonParticipant.create({
      data: {
        seasonId,
        userId,
        registeredAt,
        participationIntent: registeredAt ? 'REGISTERED' : 'UNDECIDED',
        campusCodeSnapshot: 'CHUNCHEON',
        genderSnapshot: 'M',
        ...(withdrawnAt ? { participantStatus: 'WITHDRAWN', withdrawnAt } : {}),
      },
    });

  async function report(reporterUserId: string, receivedAt: Date) {
    await admin.reportCase.create({
      data: {
        reporterUserId,
        targetType: 'PROFILE',
        targetId: 'target',
        reason: 'THREAT',
        riskTier: 'HIGH',
        falseReportDisclaimerAcceptedAt: receivedAt,
        targetSnapshot: { schemaVersion: 1 },
        receivedAt,
      },
    });
  }

  it('하루의 가입을 경로·링크·캠퍼스로 하나씩 나누어 센다', async () => {
    await seedPromotionLink(admin, LINK_ID, { channel: 'PRINT', campaign: 'spring' });
    await member('a', { signedUpAt: kst(WEEK_0), channel: 'PRINT', linkId: LINK_ID });
    await member('b', { signedUpAt: kst(WEEK_0), channel: 'SEARCH', campus: 'SAMCHEOK' });
    await member('c', { signedUpAt: kst(WEEK_0) });

    await closeAt(kst('2027-01-05'));

    expect(await countsOf(admin, 'signed_up', WEEK_0)).toEqual({
      'ALL ALL': 3,
      'CHANNEL PRINT': 1,
      'CHANNEL SEARCH': 1,
      'CHANNEL UNKNOWN': 1,
      [`LINK ${LINK_ID}`]: 1,
      'CAMPUS CHUNCHEON': 2,
      'CAMPUS SAMCHEOK': 1,
    });
  });

  it('같은 하루와 한 주를 다시 굳히거나 그 뒤에 탈퇴해도 합계가 같다', async () => {
    await member('stays', { signedUpAt: kst(WEEK_0), channel: 'SEARCH' });
    await member('leaves', { signedUpAt: kst(WEEK_0), channel: 'SOCIAL' });
    await seen('stays', kst('2027-01-05'));
    await seen('leaves', kst('2027-01-05'));
    const totals = async () => [
      await admin.productMetricCount.findMany({
        orderBy: [{ startsOn: 'asc' }, { metric: 'asc' }, { axis: 'asc' }, { value: 'asc' }],
      }),
      await admin.productMetricCohort.findMany({
        where: { startsOn: toDateColumn(WEEK_0) },
        orderBy: [{ cohort: 'asc' }, { axis: 'asc' }, { value: 'asc' }],
      }),
    ];

    await closeAt(kst(WEEK_1));
    const closed = await totals();
    await seedWithdrawal(admin, 'leaves', kst(WEEK_1, '13:00'));

    expect(await closeAt(kst(WEEK_1, '14:00'))).toEqual({ closedDays: 0, closedWeeks: 0 });
    expect(await totals()).toEqual(closed);
    expect(await countsOf(admin, 'member_active', WEEK_0)).toEqual({
      'ALL ALL': 2,
      'CAMPUS CHUNCHEON': 2,
    });
  });

  it('겹쳐 돈 두 실행이 같은 기간을 한 번만 쓴다', async () => {
    await member('a', { signedUpAt: kst(WEEK_0) });
    await seen('a', kst(WEEK_0));
    setDatabaseClock(suite, kst(WEEK_1));

    await Promise.all([command().execute(kst(WEEK_1)), command().execute(kst(WEEK_1))]);

    expect(await countsOf(admin, 'signed_up', WEEK_0)).toMatchObject({ 'ALL ALL': 1 });
    expect(await countsOf(admin, 'member_active', WEEK_0)).toMatchObject({ 'ALL ALL': 1 });
    expect(await periodsOf(admin, 'WEEK')).toEqual([WEEK_0]);
  });

  it('한국 시간 월요일 0시 앞뒤의 접속은 다른 주에 든다', async () => {
    await member('before', { signedUpAt: kst(SINCE) });
    await member('after', { signedUpAt: kst(SINCE), campus: 'SAMCHEOK' });
    await seen('before', new Date(kst(WEEK_1, '00:00').getTime() - 1));
    await seen('after', kst(WEEK_1, '00:00'));

    await closeAt(kst(WEEK_2));

    expect(await countsOf(admin, 'member_active', WEEK_0)).toEqual({
      'ALL ALL': 1,
      'CAMPUS CHUNCHEON': 1,
    });
    expect(await countsOf(admin, 'member_active', WEEK_1)).toEqual({
      'ALL ALL': 1,
      'CAMPUS SAMCHEOK': 1,
    });
  });

  it('여러 번 접속한 회원도 한 번이고, 캠퍼스별 수를 더하면 전체와 같다', async () => {
    await member('a', { signedUpAt: kst(SINCE) });
    await member('b', { signedUpAt: kst(SINCE), campus: 'SAMCHEOK' });
    await member('failed', { signedUpAt: kst(SINCE) });
    await seen('a', kst(WEEK_0), kst('2027-01-06'));
    await seedSeen(admin, 'b', kst(WEEK_0), 'SESSION_REFRESH_SUCCESS');
    await seedSeen(admin, 'failed', kst(WEEK_0), 'LOGIN_FAILURE');

    await closeAt(kst(WEEK_1));

    expect(await countsOf(admin, 'member_active', WEEK_0)).toEqual({
      'ALL ALL': 2,
      'CAMPUS CHUNCHEON': 1,
      'CAMPUS SAMCHEOK': 1,
    });
  });

  it('가입한 주의 처음 인원은 뒤에 탈퇴한 회원이 있어도 그대로다', async () => {
    await member('stays', { signedUpAt: kst(WEEK_0), channel: 'SEARCH' });
    await member('leaves', { signedUpAt: kst(WEEK_0), channel: 'SEARCH' });
    await seen('stays', kst(WEEK_0), kst(WEEK_1));
    await seen('leaves', kst(WEEK_0));
    await closeAt(kst('2027-01-05'));
    await seedWithdrawal(admin, 'leaves', kst('2027-01-06'));

    await closeAt(kst(WEEK_1));
    await closeAt(kst(WEEK_2));

    const axes = ['ALL ALL', 'CHANNEL SEARCH', 'CAMPUS CHUNCHEON'];
    const same = (value: number[]) => Object.fromEntries(axes.map((axis) => [axis, value]));
    expect(await cohortOf(WEEK_0, WEEK_0)).toEqual(same([2, 1]));
    expect(await cohortOf(WEEK_1, WEEK_0)).toEqual(same([2, 1]));
    expect(await weeksLaterOf(WEEK_0, WEEK_0)).toBe(0);
    expect(await weeksLaterOf(WEEK_1, WEEK_0)).toBe(1);
  });

  it('하루라도 세지 않은 가입 주는 따라가지 않는다', async () => {
    // The policy came into effect on Friday, so that week has no Monday to Thursday.
    await member('early', { signedUpAt: kst(SINCE) });
    await seen('early', kst(WEEK_0));

    await closeAt(kst(WEEK_1));

    expect(await countsOf(admin, 'signed_up', SINCE)).toMatchObject({ 'ALL ALL': 1 });
    expect(await admin.productMetricCohort.count()).toBe(0);
  });

  it('시즌 묶음은 매칭을 시작한 주가 0주이고, 늦게 등록한 회원은 등록한 주부터 든다', async () => {
    await seedSeason('season', { matchingStartsOn: '2027-01-06', endsOn: '2027-02-28' });
    for (const id of ['first', 'late', 'undecided', 'dropped']) {
      await member(id, { signedUpAt: kst(SINCE) });
      await seen(id, kst(WEEK_0), kst(WEEK_1));
    }
    await participate('season', 'first', kst('2027-01-02'));
    await participate('season', 'late', kst(WEEK_1));
    await participate('season', 'undecided', null);
    await participate('season', 'dropped', kst('2027-01-03'), kst('2027-01-05'));

    await closeAt(kst(WEEK_2));

    expect(await cohortOf(WEEK_0, 'season')).toEqual({ 'ALL ALL': [2, 2] });
    expect(await cohortOf(WEEK_1, 'season')).toEqual({ 'ALL ALL': [3, 3] });
    expect(await weeksLaterOf(WEEK_0, 'season')).toBe(0);
    expect(await weeksLaterOf(WEEK_1, 'season')).toBe(1);
  });

  it('시행일보다 앞에 시즌에 등록한 회원은 시즌 묶음에 들지 않는다', async () => {
    await seedSeason('season', { matchingStartsOn: WEEK_0, endsOn: '2027-02-28' });
    for (const id of ['before', 'since']) {
      await member(id, { signedUpAt: kst('2026-12-01') });
      await seen(id, kst(WEEK_0));
    }
    await participate('season', 'before', new Date(toKstStartMs(SINCE) - 1));
    await participate('season', 'since', new Date(toKstStartMs(SINCE)));

    await closeAt(kst(WEEK_1));

    expect(await cohortOf(WEEK_0, 'season')).toEqual({ 'ALL ALL': [1, 1] });
  });

  it('시즌에 등록한 회원은 탈퇴한 뒤에도 처음 인원에 남는다', async () => {
    await seedSeason('season', { matchingStartsOn: WEEK_0, endsOn: '2027-02-28' });
    for (const id of ['stays', 'leaves']) {
      await member(id, { signedUpAt: kst(SINCE) });
      await participate('season', id, kst(WEEK_0));
      await seen(id, kst(WEEK_0));
    }
    await seedWithdrawal(admin, 'leaves', kst('2027-01-06'));

    await closeAt(kst(WEEK_1));

    expect(await cohortOf(WEEK_0, 'season')).toEqual({ 'ALL ALL': [2, 1] });
  });

  it('탈퇴·신고·차단은 나누지 않고 세고, 재가입 때 이어진 차단은 세지 않는다', async () => {
    for (const id of ['a', 'b', 'c']) await member(id, { signedUpAt: kst(SINCE) });
    await report('a', kst(WEEK_0));
    await report('c', kst(WEEK_1));
    const block = await admin.userBlock.create({
      data: { blockerUserId: 'a', blockedUserId: 'b', blockedAt: kst(WEEK_0) },
    });
    await admin.userBlock.create({
      data: {
        blockerUserId: 'a',
        blockedUserId: 'c',
        blockedAt: kst(WEEK_0),
        carriedFromBlockId: block.id,
      },
    });
    await seedWithdrawal(admin, 'b', kst('2027-01-06'));

    await closeAt(kst(WEEK_1));

    expect(await countsOf(admin, 'member_withdrew', WEEK_0)).toEqual({ 'ALL ALL': 1 });
    expect(await countsOf(admin, 'report_received', WEEK_0)).toEqual({ 'ALL ALL': 1 });
    expect(await countsOf(admin, 'member_blocked', WEEK_0)).toEqual({ 'ALL ALL': 1 });
  });

  it.each([
    ['점검 계정은', { kind: 'SYNTHETIC_OWNER_CHECK' }],
    ['통계에서 뺀 회원은', { uncountedAt: kst(SINCE) }],
  ] as const)('%s 어느 수에도 들지 않는다', async (_label, mark) => {
    await seedSeason('season', { matchingStartsOn: WEEK_0, endsOn: '2027-02-28' });
    await member('target', { signedUpAt: kst(SINCE) });
    for (const id of ['left-out', 'left-out-too']) {
      await member(id, { signedUpAt: kst(WEEK_0), channel: 'SEARCH', ...mark });
      await seen(id, kst(WEEK_0));
      await participate('season', id, kst(WEEK_0));
      await report(id, kst(WEEK_0));
    }
    await admin.userBlock.create({
      data: { blockerUserId: 'left-out', blockedUserId: 'target', blockedAt: kst(WEEK_0) },
    });
    await seedWithdrawal(admin, 'left-out-too', kst('2027-01-06'));

    await closeAt(kst(WEEK_1));

    const counted = await admin.productMetricCount.findMany({
      where: { startsOn: { gte: toDateColumn(WEEK_0) } },
    });
    expect(counted).toEqual([]);
    expect(await admin.productMetricCohort.count()).toBe(0);
    expect(await periodsOf(admin, 'WEEK')).toEqual([WEEK_0]);
  });

  it('아무도 접속하지 않은 주에도 기간 행이 있고, 끝나지 않은 주에는 없다', async () => {
    await closeAt(kst(WEEK_2));

    expect(await periodsOf(admin, 'WEEK')).toEqual([WEEK_0, WEEK_1]);
    expect(await admin.productMetricCount.count()).toBe(0);
  });

  it('방문이 없던 날에도 돌았으면 방문 하루 행이 있고, 하루 내내 멈춘 날에는 없다', async () => {
    await closeAt(kst('2027-01-04'));
    await closeAt(kst('2027-01-06'));

    expect(await periodsOf(admin, 'VISIT_DAY')).toEqual(['2027-01-04', '2027-01-06']);
    // The database still knows the signups of the day nothing ran on.
    expect(await periodsOf(admin, 'DATABASE_DAY')).toEqual([
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
    ]);
  });

  it('밀린 기간은 12주 안에서만 채우고, 시행일 앞은 채우지 않는다', async () => {
    await member('before-policy', { signedUpAt: kst('2026-12-31') });
    await closeAt(kst('2027-01-02'));
    expect(await periodsOf(admin, 'DATABASE_DAY')).toEqual([SINCE]);

    await closeAt(kst('2027-07-01'));

    const days = await periodsOf(admin, 'DATABASE_DAY');
    expect(days.slice(0, 2)).toEqual([SINCE, '2027-04-08']);
    expect(days.at(-1)).toBe('2027-06-30');
    const weeks = await periodsOf(admin, 'WEEK');
    expect([weeks[0], weeks.at(-1)]).toEqual(['2027-04-12', '2027-06-21']);
  });

  it.each([
    ['두 행이 없는 판이 시행 중이면', { effectiveDate: '2027-01-05', rows: [] }],
    ['한 행만 있는 판이 시행 중이면', { effectiveDate: '2027-01-05', rows: ['가입 경로'] }],
  ])('%s 아무것도 세지 않는다', async (_label, version) => {
    await seedPrivacyPolicy(admin, { ...version, noticeClass: 'GENERAL' });
    await member('a', { signedUpAt: kst(SINCE) });

    expect(await closeAt(kst(WEEK_1))).toEqual({ closedDays: 0, closedWeeks: 0 });
    expect(await admin.productMetricPeriod.count()).toBe(0);
  });

  it('한 기간을 쓰다 실패하면 그 기간의 행이 하나도 남지 않고 다음 실행이 채운다', async () => {
    await member('a', { signedUpAt: kst(SINCE) });
    // The second insert of the transaction fails because this row is already there.
    const inTheWay = {
      startsOn: toDateColumn(SINCE),
      metric: 'signed_up',
      axis: 'CAMPUS',
      value: 'CHUNCHEON',
    };
    await admin.productMetricCount.create({ data: { ...inTheWay, count: 9 } });

    await expect(closeAt(kst('2027-01-02'))).rejects.toThrow();
    expect(await periodsOf(admin, 'DATABASE_DAY')).toEqual([]);

    await admin.productMetricCount.deleteMany({ where: inTheWay });
    await closeAt(kst('2027-01-02'));
    expect(await countsOf(admin, 'signed_up', SINCE)).toEqual({
      'ALL ALL': 1,
      'CHANNEL UNKNOWN': 1,
      'CAMPUS CHUNCHEON': 1,
    });
  });
});
