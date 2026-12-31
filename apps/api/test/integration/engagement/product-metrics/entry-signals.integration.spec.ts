import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { addDays, type EntrySignalResponse } from '@repo/product-metrics-contract';
import { ProductMetricsMetricsService } from '#engagement/product-metrics/observability/product-metrics-metrics.service.js';
import { formatKstDate } from '#platform/time/kst-date.js';
import { createIntegrationAdminPrisma } from '#api-test/integration/_support/integration-db.js';
import { useIntegrationTestSuite } from '#api-test/integration/_support/integration-suite.js';
import {
  countsOf,
  forgetCollectionAnswer,
  seedPrivacyPolicy,
  seedPromotionLink,
} from './product-metrics.fixture.js';

const LINK_ID = '6f1c0c0e-6c1f-4f0e-9a53-0d1f5a3f7b11';
const TAGS = { source: 'dormitory', medium: 'poster', campaign: 'spring' };

// The day of a signal comes from the database clock, so these cases count on the real day.
describe('Entry signals', () => {
  const suite = useIntegrationTestSuite('entry_signals');
  let admin: PrismaClient;
  let today: string;

  beforeAll(() => {
    admin = createIntegrationAdminPrisma(suite.databaseSandbox);
  });
  afterAll(() => admin.$disconnect());
  beforeEach(async () => {
    today = formatKstDate(await suite.prisma.getDatabaseNow());
    forgetCollectionAnswer(suite);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const send = (body: Record<string, unknown>) =>
    request(suite.app.getHttpServer() as Parameters<typeof request>[0])
      .post('/api/entry/signals')
      .send(body);
  const visit = { action: 'visited', entryPage: 'LANDING', channel: 'SEARCH', linkId: null };
  const arrival = { action: 'visited', entryPage: 'LANDING', tags: TAGS };

  async function answerOf(body: Record<string, unknown>): Promise<EntrySignalResponse> {
    return (await send(body).expect(200)).body as EntrySignalResponse;
  }
  async function startCounting() {
    await seedPrivacyPolicy(admin, { effectiveDate: addDays(today, -1) });
  }

  it('두 행이 없는 판이 시행 중이면 세지 않고, 두 행이 있는 판이 시행되면 센다', async () => {
    await seedPrivacyPolicy(admin, { effectiveDate: addDays(today, -1), rows: [] });
    await seedPrivacyPolicy(admin, { effectiveDate: addDays(today, 1), noticeClass: 'GENERAL' });

    expect(await answerOf(visit)).toEqual({ counted: false, reason: 'NOT_COUNTING' });
    expect(await admin.productMetricCount.count()).toBe(0);

    await seedPrivacyPolicy(admin, { effectiveDate: today, noticeClass: 'GENERAL' });
    forgetCollectionAnswer(suite);

    expect(await answerOf(visit)).toEqual({
      counted: true,
      day: today,
      source: { channel: 'SEARCH', entryPage: 'LANDING', linkId: null },
    });
    expect(await countsOf(admin, 'visited', today)).toEqual({
      'ALL ALL': 1,
      'CHANNEL SEARCH': 1,
      'ENTRY LANDING': 1,
    });
  });

  it('가입 화면과 학교 이메일 인증은 첫 화면으로 나누지 않는다', async () => {
    await startCounting();

    await answerOf({ ...visit, action: 'signup_opened', entryPage: 'SIGNUP' });
    await answerOf({ ...visit, action: 'school_email_verified', entryPage: 'SIGNUP' });

    const once = { 'ALL ALL': 1, 'CHANNEL SEARCH': 1 };
    expect(await countsOf(admin, 'signup_opened')).toEqual(once);
    expect(await countsOf(admin, 'school_email_verified')).toEqual(once);
  });

  it('동시에 온 신호를 하나도 빠뜨리지 않고 더한다', async () => {
    await startCounting();
    await seedPromotionLink(admin, LINK_ID, { channel: 'PRINT', campaign: 'spring' });

    await Promise.all(Array.from({ length: 20 }, (_, index) => send(index % 2 ? visit : arrival)));

    expect(await countsOf(admin, 'visited')).toEqual({
      'ALL ALL': 20,
      'CHANNEL SEARCH': 10,
      'CHANNEL PRINT': 10,
      'ENTRY LANDING': 20,
      [`LINK ${LINK_ID}`]: 10,
    });
  });

  it.each([
    ['끝내지 않은', undefined],
    ['끝낸', new Date('2026-12-01T00:00:00.000Z')],
  ])(
    '%s 홍보 링크의 이름표나 id로 온 신호는 그 링크와 링크의 경로로 센다',
    async (_label, endedAt) => {
      await startCounting();
      await seedPromotionLink(admin, LINK_ID, { channel: 'PRINT', campaign: 'spring', endedAt });
      const source = { channel: 'PRINT', entryPage: 'LANDING', linkId: LINK_ID };

      expect(await answerOf(arrival)).toEqual({ counted: true, day: today, source });
      // The channel a browser names does not win over the one the link has.
      expect(await answerOf({ ...visit, linkId: LINK_ID })).toEqual({
        counted: true,
        day: today,
        source,
      });
      expect(await countsOf(admin, 'visited')).toEqual({
        'ALL ALL': 2,
        'CHANNEL PRINT': 2,
        'ENTRY LANDING': 2,
        [`LINK ${LINK_ID}`]: 2,
      });
    },
  );

  it('등록하지 않은 이름표는 OTHER로 세고 이름표를 남기지 않는다', async () => {
    await startCounting();

    const answer = await answerOf({ ...arrival, tags: { ...TAGS, campaign: 'someone-made' } });

    expect(answer).toEqual({
      counted: true,
      day: today,
      source: { channel: 'OTHER', entryPage: 'LANDING', linkId: null },
    });
    expect(await countsOf(admin, 'visited')).toEqual({
      'ALL ALL': 1,
      'CHANNEL OTHER': 1,
      'ENTRY LANDING': 1,
    });
    expect(await admin.promotionLink.count()).toBe(0);
  });

  it.each([
    ['목록에 없는 경로', { ...visit, channel: 'not-a-channel' }],
    ['목록에 없는 첫 화면', { ...visit, entryPage: '/not-a-page' }],
    ['브라우저가 알릴 수 없는 지표', { ...visit, action: 'signed_up' }],
    ['규칙에 맞지 않는 이름표', { ...arrival, tags: { ...TAGS, campaign: 'Not A Tag' } }],
    ['셋이 다 있지 않은 이름표', { ...arrival, tags: { source: 'dormitory' } }],
    ['정한 것 밖의 값', { ...visit, referrer: 'https://not-allowed.example/path' }],
  ])('%s은 400이고 아무것도 세지 않지만, 거절한 수는 관측에 남는다', async (_label, body) => {
    await startCounting();
    const recorded = vi.spyOn(suite.app.get(ProductMetricsMetricsService), 'recordEntrySignal');

    const response = await send(body).expect(400);

    expect(response.text).not.toMatch(/not-a-channel|not-a-page|Not A Tag|not-allowed/u);
    expect(await admin.productMetricCount.count()).toBe(0);
    await vi.waitFor(() => expect(recorded.mock.calls).toEqual([['refused']]));
  });
});
