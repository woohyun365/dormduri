import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDays,
  formatSignupSource,
  SIGNUP_SOURCE_HEADER,
  type EntrySource,
} from '@repo/product-metrics-contract';
import { ProductMetricsCollection } from '#engagement/product-metrics/collection/product-metrics-collection.service.js';
import { ProductMetricsMetricsService } from '#engagement/product-metrics/observability/product-metrics-metrics.service.js';
import { formatKstDate, toDateColumn } from '#platform/time/kst-date.js';
import { signupBody } from '../../user/auth/auth-http-boundary.fixture.js';
import {
  DAY_MS,
  emailOf,
  useAccountRejoinFixture,
} from '../../user/account-lifecycle/account-rejoin.fixture.js';
import {
  forgetCollectionAnswer,
  seedPrivacyPolicy,
  seedPromotionLink,
} from './product-metrics.fixture.js';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const FROM_SEARCH: EntrySource = { channel: 'SEARCH', entryPage: 'NOTICE', linkId: null };

// The signup keeps where the member came from after it is committed, so a case waits for the outcome it is counted under.
describe('Signup source', () => {
  const fixture = useAccountRejoinFixture('signup_source');
  let now: Date;
  let today: string;

  beforeEach(async () => {
    now = await fixture.suite.prisma.getDatabaseNow();
    today = formatKstDate(now);
    forgetCollectionAnswer(fixture.suite);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // The signup reference data has a policy without the rows, in effect since yesterday.
  const startCounting = () =>
    seedPrivacyPolicy(fixture.admin, { effectiveDate: today, noticeClass: 'GENERAL' });
  const collection = () => fixture.suite.app.get(ProductMetricsCollection, { strict: false });
  const watchOutcome = () =>
    vi.spyOn(
      fixture.suite.app.get(ProductMetricsMetricsService, { strict: false }),
      'recordSignupSource',
    );
  const sources = () => fixture.admin.signupAttribution.findMany({ orderBy: { userId: 'asc' } });

  /** Signs up through the real route with this header value and returns the answer. */
  async function signUpWith(name: string, header?: string) {
    const email = emailOf(name);
    const grant = await fixture.signupGrant(email);
    const shown = await fixture.admin.legalDocumentVersion.findFirstOrThrow({
      where: { kind: 'PRIVACY_POLICY', effectiveDate: { lte: toDateColumn(today) } },
      orderBy: { effectiveDate: 'desc' },
    });
    const body = signupBody(email, { nickname: '가입경로' });
    const call = fixture.auth.signup(
      {
        ...body,
        legalAcceptances: { ...body.legalAcceptances, privacyPolicyVersionIdShown: shown.id },
      },
      grant,
    );
    return header === undefined ? call : call.set(SIGNUP_SOURCE_HEADER, header);
  }

  async function seedSource(userId: string, createdAt: Date) {
    await fixture.seedMember(userId);
    await fixture.admin.signupAttribution.create({
      data: { userId, channel: 'SEARCH', entryPage: 'LANDING', createdAt },
    });
  }

  it('두 행이 있는 판이 시행된 뒤의 가입은 경로를 남기고, 그 전의 가입은 남기지 않는다', async () => {
    const outcome = watchOutcome();

    expect((await signUpWith('before', formatSignupSource(FROM_SEARCH))).status).toBe(201);
    await vi.waitFor(() => expect(outcome).toHaveBeenLastCalledWith('not_counting'));
    expect(await sources()).toEqual([]);

    await startCounting();
    forgetCollectionAnswer(fixture.suite);
    await fixture.admin.userDisplayIdentity.deleteMany();
    expect((await signUpWith('after', formatSignupSource(FROM_SEARCH))).status).toBe(201);
    await vi.waitFor(() => expect(outcome).toHaveBeenLastCalledWith('counted'));

    const account = await fixture.admin.userAccount.findUniqueOrThrow({
      where: { emailNormalized: emailOf('after') },
    });
    expect(await sources()).toMatchObject([
      { userId: account.id, channel: 'SEARCH', entryPage: 'NOTICE', promotionLinkId: null },
    ]);
  });

  it.each([
    ['header가 없는', undefined],
    ['목록에 없는 값의', 'https://not-allowed.example;LANDING;-'],
  ])('%s 가입도 되고 경로는 알 수 없음으로 남는다', async (_label, header) => {
    await startCounting();
    const outcome = watchOutcome();

    expect((await signUpWith('unknown', header)).status).toBe(201);
    await vi.waitFor(() => expect(outcome).toHaveBeenCalledWith('counted'));

    expect(await sources()).toMatchObject([
      { channel: 'UNKNOWN', entryPage: 'OTHER', promotionLinkId: null },
    ]);
  });

  it('등록한 홍보 링크로 온 가입은 링크와 링크의 경로로 남고, 없는 링크는 비운다', async () => {
    await startCounting();
    await seedPromotionLink(fixture.admin, LINK_ID, { channel: 'PRINT', campaign: 'spring' });
    const outcome = watchOutcome();

    await signUpWith('linked', formatSignupSource({ ...FROM_SEARCH, linkId: LINK_ID }));
    await vi.waitFor(() => expect(outcome).toHaveBeenCalledTimes(1));
    expect(await sources()).toMatchObject([{ channel: 'PRINT', promotionLinkId: LINK_ID }]);

    await fixture.admin.signupAttribution.deleteMany();
    await fixture.admin.userDisplayIdentity.deleteMany();
    const missing = LINK_ID.replace('6f1c', '0000');
    await signUpWith('unlinked', formatSignupSource({ ...FROM_SEARCH, linkId: missing }));
    await vi.waitFor(() => expect(outcome).toHaveBeenCalledTimes(2));
    expect(await sources()).toMatchObject([{ channel: 'SEARCH', promotionLinkId: null }]);
  });

  it('경로를 남기지 못하거나 판 읽기가 끝나지 않아도 가입의 답은 같다', async () => {
    await startCounting();
    const outcome = watchOutcome();
    const answers: { status: number; body: string[]; user: string[] }[] = [];
    const answerOf = async (name: string) => {
      const response = await signUpWith(name, formatSignupSource(FROM_SEARCH));
      await fixture.admin.userDisplayIdentity.deleteMany();
      const body = response.body as { user: object };
      answers.push({
        status: response.status,
        body: Object.keys(body).sort(),
        user: Object.keys(body.user).sort(),
      });
    };

    await answerOf('kept');
    await vi.waitFor(() => expect(outcome).toHaveBeenLastCalledWith('counted'));
    vi.spyOn(collection(), 'countingSince').mockRejectedValueOnce(new Error('policy read failed'));
    await answerOf('failed');
    await vi.waitFor(() => expect(outcome).toHaveBeenLastCalledWith('failed'));
    vi.spyOn(collection(), 'countingSince').mockReturnValueOnce(new Promise(() => undefined));
    await answerOf('stuck');

    expect(answers[0]?.status).toBe(201);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await sources()).toHaveLength(1);
  });

  it('탈퇴하면 그 회원의 가입 경로만 바로 지운다', async () => {
    await seedSource('leaves', now);
    await seedSource('stays', now);

    await fixture.withdraw('leaves');

    expect((await sources()).map(({ userId }) => userId)).toEqual(['stays']);
  });

  it('파기는 1년이 지난 가입 경로와 탈퇴한 회원에게 남은 가입 경로를 지우고 기록한다', async () => {
    const yearAgo = now.getTime() - 365 * DAY_MS;
    await seedSource('old', new Date(yearAgo - 1_000));
    await seedSource('young', new Date(yearAgo + 60_000));
    await seedSource('withdrawn', now);
    // Left behind as a write that comes after the withdrawal would.
    await fixture.admin.userAccount.update({
      where: { id: 'withdrawn' },
      data: { deletedAt: now },
    });

    const sweep = await fixture.sweep(now);

    expect(sweep.results['signup-attributions']).toMatchObject({ disposedCount: 2 });
    expect((await sources()).map(({ userId }) => userId)).toEqual(['young']);
    expect(await recordedOf('signup-attributions')).toEqual([{ deletedCount: 2 }]);
  });

  it('파기는 센 날부터 3년이 지난 합계와 기간 행을 지우고 기록한다', async () => {
    const due = addDays(today, -3 * 365);
    for (const day of [due, addDays(due, 1)]) {
      const startsOn = toDateColumn(day);
      await fixture.admin.productMetricPeriod.create({
        data: { kind: 'WEEK', startsOn, computedAt: now },
      });
      await fixture.admin.productMetricCount.create({
        data: { startsOn, metric: 'member_active', axis: 'ALL', value: 'ALL', count: 3 },
      });
      await fixture.admin.productMetricCohort.create({
        data: {
          startsOn,
          metric: 'member_stayed',
          cohortKind: 'SIGNUP_WEEK',
          cohort: day,
          axis: 'ALL',
          value: 'ALL',
          weeksLater: 0,
          initialCount: 3,
          stayedCount: 2,
        },
      });
    }

    const sweep = await fixture.sweep(now);

    expect(sweep.results['product-metrics']).toMatchObject({ disposedCount: 3 });
    const left = await Promise.all([
      fixture.admin.productMetricPeriod.findMany({ select: { startsOn: true } }),
      fixture.admin.productMetricCount.findMany({ select: { startsOn: true } }),
      fixture.admin.productMetricCohort.findMany({ select: { startsOn: true } }),
    ]);
    expect(left).toEqual(Array(3).fill([{ startsOn: toDateColumn(addDays(due, 1)) }]));
    expect(await recordedOf('product-metrics')).toEqual([{ deletedCount: 3 }]);
  });

  const recordedOf = (task: string) =>
    fixture.admin.dataDisposalRecord.findMany({ where: { task }, select: { deletedCount: true } });
});
