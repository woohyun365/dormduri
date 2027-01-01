import { randomUUID } from 'node:crypto';
import {
  addDays,
  productMetricsResponseSchema,
  promotionLinkListResponseSchema,
  promotionLinkResponseSchema,
  weekStartOf,
} from '@repo/product-metrics-contract';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bearer,
  bootstrapOwner,
  inviteOperator,
  startBackofficeTestApp,
  type BackofficeTestApp,
  type RegisteredOperator,
} from '../support/backoffice-test-app.js';
import {
  createIntegrationSandbox,
  type IntegrationSandbox,
} from '../support/integration-database.js';
import { reportData, type ReportData } from '../support/report-data.js';

/**
 * The product report and the promotion links, against real PostgreSQL as `dormduri_backoffice` with the grant table
 * applied (README §19).
 */
describe('backoffice product metrics', () => {
  let sandbox: IntegrationSandbox;
  let test: BackofficeTestApp;
  let data: ReportData;
  let owner: RegisteredOperator;
  const others: RegisteredOperator[] = [];

  const get = (path: string, operator = owner) => test.http.get(path).set(bearer(operator.token));
  const post = (path: string, body: object = {}, operator = owner) =>
    test.http.post(path).set(bearer(operator.token)).send(body);
  const link = (campaign: string, overrides: object = {}) => ({
    name: '기숙사 포스터',
    channel: 'PRINT',
    page: 'SIGNUP',
    tags: { source: 'poster', medium: 'print', campaign },
    ...overrides,
  });
  const create = async (campaign: string) =>
    promotionLinkResponseSchema.parse(
      (await post('/promotion-links', link(campaign)).expect(200)).body,
    ).link;
  const auditOf = (targetId: string) =>
    data.db.adminAuditEvent.findMany({ where: { targetId }, orderBy: { occurredAt: 'asc' } });
  const koreanDay = () =>
    new Date(test.clock.now().getTime() + 9 * 60 * 60_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    sandbox = await createIntegrationSandbox('bo_product_metrics');
    data = reportData(sandbox);
    test = await startBackofficeTestApp(sandbox);
    owner = await bootstrapOwner(test);
    for (const role of [
      'SUPPORT_OPERATOR',
      'CONTENT_EDITOR',
      'AUDITOR',
      'RETENTION_OFFICER',
    ] as const) {
      const operator = await inviteOperator(test, owner, `${role.toLowerCase()}@backoffice.test`);
      await data.db.adminRoleAssignment.create({
        data: { id: randomUUID(), accountId: operator.accountId, role },
      });
      others.push(operator);
    }
  });

  afterAll(async () => {
    await test?.close();
    await data?.close();
    await sandbox?.cleanup();
  });

  it('opens to the owner only', async () => {
    const made = await create('owner-only');
    for (const operator of others) {
      for (const refused of [
        await get('/product-metrics', operator),
        await get('/promotion-links', operator),
        await post('/promotion-links', link('refused'), operator),
        await post(`/promotion-links/${made.id}/end`, {}, operator),
      ]) {
        expect(refused.status).toBe(403);
        expect(refused.body.error.code).toBe('permission_denied');
      }
    }
    await test.http.get('/product-metrics').expect(401);
  });

  it('has nothing counted before the first period, and refuses a campus outside the list', async () => {
    const empty = productMetricsResponseSchema.parse(
      (await get('/product-metrics').expect(200)).body,
    );
    expect(empty).toMatchObject({
      range: 'FOUR_WEEKS',
      campus: null,
      countingSince: null,
      days: null,
      weeks: [],
    });
    await get('/product-metrics?campus=SEOUL').expect(400);
    await get('/product-metrics?range=ALL').expect(400);
  });

  it('reads the stored sums of the ended periods and records no view', async () => {
    const today = koreanDay();
    const lastWeek = addDays(weekStartOf(today), -7);
    const since = addDays(lastWeek, -28);
    const days = Array.from({ length: 60 }, (_, index) => addDays(since, index)).filter(
      (day) => day <= today,
    );
    const periods = [
      ...days.map((day) => ['VISIT_DAY', day] as const),
      ...days.filter((day) => day < today).map((day) => ['DATABASE_DAY', day] as const),
      ...[0, 7, 14, 21, 28].map((offset) => ['WEEK', addDays(since, offset)] as const),
    ];
    await data.db.productMetricPeriod.createMany({
      data: periods.map(([kind, day]) => ({
        kind,
        startsOn: new Date(day),
        computedAt: new Date(),
      })),
    });
    const sum = (metric: string, day: string, count: number, axis = 'ALL', value = 'ALL') => ({
      metric,
      startsOn: new Date(day),
      axis,
      value,
      count,
    });
    const yesterday = addDays(today, -1);
    await data.db.productMetricCount.createMany({
      data: [
        sum('visited', today, 500),
        sum('visited', yesterday, 40),
        sum('visited', yesterday, 40, 'CHANNEL', 'SEARCH'),
        sum('signed_up', yesterday, 6),
        sum('signed_up', yesterday, 6, 'CHANNEL', 'SEARCH'),
        sum('member_active', lastWeek, 21),
        sum('member_active', lastWeek, 9, 'CAMPUS', 'SAMCHEOK'),
      ],
    });
    const cohort = (axis: string, value: string, initialCount: number, stayedCount: number) => ({
      startsOn: new Date(lastWeek),
      metric: 'member_stayed',
      cohortKind: 'SIGNUP_WEEK',
      cohort: since,
      axis,
      value,
      weeksLater: 4,
      initialCount,
      stayedCount,
    });
    await data.db.productMetricCohort.createMany({
      data: [
        cohort('ALL', 'ALL', 20, 11),
        cohort('CHANNEL', 'SEARCH', 12, 7),
        cohort('CAMPUS', 'SAMCHEOK', 5, 2),
      ],
    });
    const views = () => data.db.adminAuditEvent.count();
    const before = await views();

    const read = async (query: string) =>
      productMetricsResponseSchema.parse((await get(`/product-metrics?${query}`).expect(200)).body);
    const all = await read('range=TWELVE_WEEKS');
    const campus = await read('range=TWELVE_WEEKS&campus=SAMCHEOK');

    expect(all).toMatchObject({
      countingSince: since,
      days: { startsOn: since, endsOn: yesterday, daysNotCounted: 0 },
      steps: { visited: 40, signedUp: 6 },
      channels: [
        {
          channel: 'SEARCH',
          visited: 40,
          signedUp: 6,
          stayedAfterFourWeeks: { initial: 12, stayed: 7 },
        },
      ],
    });
    expect(all.weeks.at(-1)).toMatchObject({
      startsOn: lastWeek,
      active: 21,
      stayedAfterFourWeeks: { initial: 20, stayed: 11 },
    });
    expect(campus.steps).toEqual(all.steps);
    expect(campus.weeks.at(-1)).toMatchObject({
      active: 9,
      stayedAfterFourWeeks: { initial: 5, stayed: 2 },
    });
    expect(await views()).toBe(before);
  });

  it('keeps a link with its page and tags, and leaves who made it in the audit log', async () => {
    const made = await create('dorm');
    expect(made).toMatchObject({ ...link('dorm'), endedAt: null });
    const [event] = await auditOf(made.id);
    expect(event).toMatchObject({
      action: 'PROMOTION_LINK_CREATE',
      actorAccountId: owner.accountId,
      targetType: 'PROMOTION_LINK',
      result: 'SUCCEEDED',
      metadata: { channel: 'PRINT', page: 'SIGNUP' },
    });
  });

  it('makes one link of the same three tags, two at once and after the first one ended', async () => {
    const answers = await Promise.all([
      post('/promotion-links', link('twice')),
      post('/promotion-links', link('twice', { name: '다른 이름', channel: 'OTHER' })),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const made = await data.db.promotionLink.findMany({ where: { utmCampaign: 'twice' } });
    expect(made).toHaveLength(1);
    await post(`/promotion-links/${made[0]!.id}/end`).expect(200);
    const again = await post('/promotion-links', link('twice'));
    expect([again.status, again.body.error.code]).toEqual([409, 'conflict']);
    expect(
      await data.db.adminAuditEvent.count({
        where: { action: 'PROMOTION_LINK_CREATE', targetId: made[0]!.id },
      }),
    ).toBe(1);
  });

  it('refuses a tag, a page or a channel outside the closed lists', async () => {
    for (const body of [
      link('Dorm Poster'),
      link('ok', { page: 'https://example.com' }),
      link('ok', { channel: 'UNKNOWN' }),
      link('ok', { name: ' ' }),
    ]) {
      expect((await post('/promotion-links', body)).status).toBe(400);
    }
  });

  it('ends a link once and keeps counting it in the list', async () => {
    const made = await create('entrance');
    const day = addDays(koreanDay(), -3);
    // The oldest link of the list, made five days ago. The visits of the day before `day` were not counted.
    const halfDay = addDays(day, -1);
    await data.db.promotionLink.update({
      where: { id: made.id },
      data: { createdAt: new Date(`${addDays(day, -2)}T12:00:00+09:00`) },
    });
    await data.db.productMetricPeriod.deleteMany({
      where: { kind: 'VISIT_DAY', startsOn: new Date(halfDay) },
    });
    await data.db.productMetricCount.createMany({
      data: [
        {
          metric: 'signed_up',
          startsOn: new Date(halfDay),
          axis: 'LINK',
          value: made.id,
          count: 5,
        },
        { metric: 'visited', startsOn: new Date(day), axis: 'LINK', value: made.id, count: 8 },
        { metric: 'signed_up', startsOn: new Date(day), axis: 'LINK', value: made.id, count: 1 },
        {
          metric: 'visited',
          startsOn: new Date(koreanDay()),
          axis: 'LINK',
          value: made.id,
          count: 99,
        },
      ],
    });

    const answers = await Promise.all([
      post(`/promotion-links/${made.id}/end`),
      post(`/promotion-links/${made.id}/end`),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const { links, daysNotCounted } = promotionLinkListResponseSchema.parse(
      (await get('/promotion-links').expect(200)).body,
    );
    const row = links.find(({ link: { id } }) => id === made.id);
    expect(row).toMatchObject({ visited: 8, signedUp: 1, link: { page: 'SIGNUP' } });
    expect(daysNotCounted).toBe(1);
    expect(row?.link.endedAt).not.toBeNull();
    expect((await auditOf(made.id)).map(({ action }) => action)).toEqual([
      'PROMOTION_LINK_CREATE',
      'PROMOTION_LINK_END',
    ]);
    await post(`/promotion-links/${randomUUID()}/end`).expect(404);
  });
});
