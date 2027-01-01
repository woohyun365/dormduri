import { describe, expect, it } from 'vitest';

import type { MeasuredStage, OperationSummary } from './measure.mjs';
import { buildReport, renderReport } from './report.mjs';
import { STAGES } from './stages.js';

const START = Date.parse('2027-01-05T03:00:00Z');
const MINUTE = 60_000;
const iso = (minutes: number) => new Date(START + minutes * MINUTE).toISOString();
const operation = (change: Partial<OperationSummary> = {}): OperationSummary => ({
  count: 100,
  averageMs: 100,
  p95Ms: 200,
  p99Ms: 300,
  outcomes: { ok: 100 },
  ...change,
});
const quiet = { count: 10, failed: 0, p95Ms: 100 };
const slow = { count: 10, failed: 0, p95Ms: 1_600 };
const measured = (change: Partial<MeasuredStage> = {}): MeasuredStage => ({
  seconds: 720,
  operations: { login: operation(), 'login-page': operation(), 'public-api': operation() },
  events: {},
  phases: {},
  steps: [],
  minutes: Array.from({ length: 12 }, () => quiet),
  connections: Array.from({ length: 145 }, (_, index) => ({
    at: START + index * 5_000,
    busy: 1,
    total: 8,
  })),
  share: {
    seconds: 720,
    busyAverage: 0.1,
    waitingAverage: 0,
    idleBusyAverage: 0,
    apiRequestSeconds: 1_000,
    hashSeconds: 100,
    codeRequests: 10,
    otherHashQueued: 0,
    dispatcherSeconds: 1,
    crowdedRequestSeconds: 0,
  },
  writes: [
    {
      operation: 'login',
      count: 10,
      p95Ms: 200,
      routeAverageMs: 100,
      apiAverageMs: 90,
      hashAverageMs: 50,
      apiP95BucketSeconds: 0.2,
    },
  ],
  conflicts: { retries: 0, exhausted: 0, deadlocks: 0, renewalConflicts: 0, writes: 1_000 },
  validity: {
    loadCpuMaxPercent: 20,
    droppedIterations: 0,
    limitedJourneyRequests: 0,
    sampleGaps: 0,
    unpreparedRatio: 0,
    rejectedLoginRatio: 0,
    entrySignalsLeftOut: 0,
  },
  memory: { rssPeakBytes: 5e8, heapPeakBytes: 2e8, heapLastMinuteBytes: 1e8 },
  host: {
    cpuPeakPercent: 30,
    apiCpuPercent: 40,
    eventLoopLagPeakSeconds: 0.01,
    codeWaitP95Ms: 900,
    throttleKeys: 20,
    loginsPerMinutePeak: 3,
    loginsPerTenMinutesPeak: 9,
    loginsLimited: 0,
    loginsThrottled: 0,
    loginWaitP95Ms: null,
    loginWaitMaxMs: null,
  },
  ...change,
});
let serial = 0;
const stage = (name: string, change: Partial<MeasuredStage> = {}, record: object = {}) => {
  serial += 1;
  return {
    record: {
      id: `${String(serial).padStart(2, '0')}-${name}`,
      stage: name,
      from: iso(0),
      to: iso(12),
      completed: true,
      imagesMatch: true,
      rehearsal: false,
      heapLimitBytes: 788_529_152,
      ...record,
    },
    measured: measured(change),
  };
};
const series = (target: string, metric: string, period: number, value: number) => ({
  target,
  metric,
  period,
  points: Array.from({ length: (60 * 60) / period }, (_, index) => ({
    at: new Date(START + index * period * 1_000).toISOString(),
    value,
  })),
});
const aws = (cpu = 10, burst = 60, credit = 1) => ({
  series: [
    series('database', 'CPUUtilization', 60, cpu),
    series('database', 'CPUCreditUsage', 300, credit),
    series('reference', 'CPUUtilization', 300, 10),
    series('reference', 'BurstCapacityPercentage', 300, burst),
  ],
});
const finding = (report: ReturnType<typeof buildReport>, id: string) =>
  report.findings.find((entry) => entry.id === id)?.ask;

describe('판정 모으기', () => {
  it('두 번이 같은 쪽이면 기준의 판정을 낸다', () => {
    const { criteria } = buildReport([stage('journey-237'), stage('journey-237')], aws());
    for (const name of ['cpu', 'connections', 'writes', 'conflicts', 'instance'])
      expect(criteria[name]?.verdict).toBe('안 걸림');
    expect(criteria.credit).toMatchObject({ verdict: '못 잼', needsAnother: true });
  });

  it('100명 60분의 credit을 낸다', () => {
    const long = { from: iso(0), to: iso(60) };
    const runs = [stage('journey-100-long', {}, long), stage('journey-100-long', {}, long)];
    expect(buildReport(runs, aws(10, 60, 3)).criteria.credit?.verdict).toBe('걸림');
    expect(buildReport(runs, aws(10, 60, 1)).criteria.credit?.verdict).toBe('안 걸림');
  });

  it('무효인 단계의 판정은 못 잼이다', () => {
    const report = buildReport([stage('journey-237', {}, { completed: false })], aws(90));
    expect(report.stages[0]?.invalid).toHaveLength(1);
    expect(report.stages[0]?.verdicts.cpu?.verdict).toBe('못 잼');
  });

  it.each([
    ['AWS 지표를 받지 않음', null],
    ['host burst가 0', aws(10, 0)],
  ])('%s이면 무효다', (_, metrics) => {
    expect(buildReport([stage('journey-237')], metrics).stages[0]?.invalid.length).toBeGreaterThan(
      0,
    );
  });

  it('기준 5가 넘으면 비교 구간을 요구하고, 있으면 그 값으로 가른다', () => {
    const over = { minutes: Array.from({ length: 12 }, () => slow) };
    const alone = buildReport([stage('journey-237', over)], aws());
    expect(alone.stages[0]).toMatchObject({
      needsComparison: true,
      verdicts: { instance: { verdict: '못 잼' } },
    });
    const both = buildReport([stage('journey-237', over), stage('compare-237', over)], aws());
    expect(both.stages[0]?.verdicts.instance?.verdict).toBe('걸림');
    const cleared = buildReport([stage('journey-237', over), stage('compare-237')], aws());
    expect(cleared.stages[0]?.verdicts.instance?.verdict).toBe('안 걸림');
  });

  it('AWS 지표를 받기 전에도 비교 구간이 필요한지 안다', () => {
    const over = { minutes: Array.from({ length: 12 }, () => slow) };
    expect(buildReport([stage('journey-237', over)], null).stages[0]?.needsComparison).toBe(true);
    expect(buildReport([stage('journey-237')], null).stages[0]?.needsComparison).toBe(false);
  });

  it('무효인 비교 구간은 쓰지 않는다', () => {
    const over = { minutes: Array.from({ length: 12 }, () => slow) };
    const report = buildReport(
      [stage('journey-237', over), stage('compare-237', over, { completed: false })],
      aws(),
    );
    expect(report.stages[0]?.verdicts.instance?.verdict).toBe('못 잼');
  });
});

describe('Owner에게 묻는 조건', () => {
  const refused = operation({ outcomes: { ok: 98, refused: 1, timeout: 1 } });

  it('237명에서 로그인이 1% 거절되면 묻는다', () => {
    expect(finding(buildReport([stage('journey-237')], aws()), 'D-LT6 1')).toBe(false);
    const report = buildReport([stage('journey-237', { operations: { login: refused } })], aws());
    expect(finding(report, 'D-LT6 1')).toBe(true);
  });

  it('유효한 단계가 없으면 못 잼이다', () => {
    const report = buildReport([stage('journey-237', {}, { completed: false })], aws());
    expect(finding(report, 'D-LT6 1')).toBeNull();
  });

  it.each([
    ['attack', 'D-LT6 2'],
    ['unknown-email', 'D-LT6 3'],
  ])('%s 구간의 정상 로그인이 두 배 느려지면 묻는다', (name, id) => {
    const phases = (p95Ms: number) => ({
      phases: { baseline: { login: operation() }, attack: { login: operation({ p95Ms }) } },
    });
    expect(finding(buildReport([stage(name, phases(400))], aws()), id)).toBe(true);
    expect(finding(buildReport([stage(name, phases(399))], aws()), id)).toBe(false);
  });

  it('몰림의 작업 하나라도 느리면 묻는다', () => {
    const operations = {
      signup: operation(),
      'reset-password': operation({ p99Ms: 3_001 }),
      'change-password': operation(),
    };
    expect(finding(buildReport([stage('burst', { operations })], aws()), 'D-LT6 4')).toBe(true);
  });

  it('작업 하나가 표본에 없으면 몰림은 못 잼이다', () => {
    const operations = { signup: operation() };
    expect(finding(buildReport([stage('burst', { operations })], aws()), 'D-LT6 4')).toBeNull();
  });

  it('RSS가 한도의 85%에 닿거나 heap 한도가 hash 몫을 남기지 않으면 묻는다', () => {
    const memory = {
      rssPeakBytes: 1_408 * 1_048_576 * 0.85,
      heapPeakBytes: 1,
      heapLastMinuteBytes: 1,
    };
    expect(finding(buildReport([stage('journey-237', { memory })], aws()), 'D-LT6 5')).toBe(true);
    const limit = { heapLimitBytes: 1_400 * 1_048_576 };
    expect(finding(buildReport([stage('journey-237', {}, limit)], aws()), 'D-LT6 5')).toBe(true);
    expect(finding(buildReport([stage('journey-237')], aws()), 'D-LT6 5')).toBe(false);
  });

  it.each([
    ['RSS', { memory: { rssPeakBytes: null, heapPeakBytes: 1, heapLastMinuteBytes: 1 } }, {}],
    ['heap', { memory: { rssPeakBytes: 1, heapPeakBytes: null, heapLastMinuteBytes: 1 } }, {}],
    ['heap 한도', {}, { heapLimitBytes: 0 }],
  ])('%s를 읽지 못했으면 memory는 못 잼이다', (_, change, record) => {
    const report = buildReport([stage('journey-237', change, record)], aws());
    expect(finding(report, 'D-LT6 5')).toBeNull();
  });

  it('한 주소를 함께 쓰는 사용자가 하나라도 막히면 묻고 비율과 기다린 시간을 적는다', () => {
    const shared = (outcomes: Record<string, number>, name = 'shared-address-20') =>
      stage(name, {
        events: { 'shared-signed-in': outcomes },
        host: { ...measured().host, loginWaitP95Ms: 61_000, loginWaitMaxMs: 62_000 },
      });
    const calm = buildReport([shared({ ok: 20 }), shared({ ok: 40 }, 'shared-address-40')], aws());
    expect(finding(calm, 'D-LT3')).toBe(false);
    expect(finding(buildReport([shared({ ok: 20 })], aws()), 'D-LT3')).toBeNull();
    const blocked = buildReport([shared({ ok: 14, blocked: 5, error: 1 })], aws());
    expect(blocked.findings.find(({ id }) => id === 'D-LT3')).toMatchObject({
      ask: true,
      value: expect.stringMatching(
        /막힌 사용자 6\/20명\(30\.0%\).*p95 61000 ms.*못 한 사용자 1명/u,
      ) as string,
    });
    const unread = buildReport(
      [stage('shared-address-20'), shared({ ok: 40 }, 'shared-address-40')],
      aws(),
    );
    expect(finding(unread, 'D-LT3')).toBeNull();
  });

  it('인증 밖 읽기가 두 배 느려지거나 thread 8로 20% 빨라지면 묻는다', () => {
    const reads = (p95Ms: number) => ({ operations: { 'public-api': operation({ p95Ms }) } });
    const report = (idle: number, busy: number, eight: number) =>
      buildReport(
        [
          stage('idle', reads(idle)),
          stage('journey-237', reads(busy)),
          stage('threadpool-8', reads(eight)),
        ],
        aws(),
      );
    expect(finding(report(100, 199, 199), 'D-LT6 6')).toBe(false);
    expect(finding(report(100, 200, 200), 'D-LT6 6')).toBe(true);
    expect(finding(report(100, 150, 120), 'D-LT6 6')).toBe(true);
  });

  it('재시작 앞뒤로 60번 넘게 통과하거나 heap이 10 MiB 넘게 남으면 묻는다', () => {
    const passed = (count: number) => ({
      operations: { 'restart-login': operation({ outcomes: { ok: count, limited: 90 } }) },
    });
    const heap = (heapLastMinuteBytes: number) => ({
      memory: { rssPeakBytes: 1, heapPeakBytes: 1, heapLastMinuteBytes },
    });
    const report = (count: number, after: number) =>
      buildReport(
        [
          stage('restart', passed(count)),
          stage('heap-baseline', heap(1e8)),
          stage('settle', heap(after)),
        ],
        aws(),
      );
    expect(finding(report(60, 1e8 + 10_485_760), 'D-LT6 throttle')).toBe(false);
    expect(finding(report(61, 1e8), 'D-LT6 throttle')).toBe(true);
    expect(finding(report(60, 1e8 + 10_485_761), 'D-LT6 throttle')).toBe(true);
  });

  it('주소 제한 시험은 막힌 자리와 정상 로그인을 함께 본다', () => {
    const all = (outcome: string, count = 1) =>
      operation({ count, outcomes: { [outcome]: count } });
    const operations = {
      'limit-short': all('ok', 30),
      'limit-short-last': all('limited'),
      'limit-long': all('ok', 120),
      'limit-long-last': all('limited'),
      'limit-forged': all('limited', 29),
      'limit-witness': all('ok', 100),
      // 53명 가운데 50명이 12분에 한 번씩 도는 섞음의 절반
      renew: all('ok', 300),
    };
    const events = {
      'limit-short-last-retry-after': { ok: 1 },
      'limit-long-last-retry-after': { ok: 1 },
      'limit-forged-retry-after': { ok: 29 },
    };
    const host = { ...measured().host, loginsLimited: 31, loginsThrottled: 31 };
    const ask = (change: Partial<MeasuredStage> = {}) =>
      finding(
        buildReport(
          [stage('addresses', { operations, events, host, ...change }, { users: 53 })],
          aws(),
        ),
        'D-LT7',
      );
    expect(ask()).toBe(false);
    expect(ask({ operations: { ...operations, 'limit-forged': all('ok', 29) } })).toBe(true);
    expect(ask({ operations: { ...operations, 'limit-witness': all('limited', 100) } })).toBe(true);
    // Retry-After가 하나라도 없으면 다르고, 읽지 못했으면 못 잼이다.
    expect(ask({ events: { ...events, 'limit-forged-retry-after': { ok: 28, error: 1 } } })).toBe(
      true,
    );
    expect(ask({ events: { ...events, 'limit-long-last-retry-after': undefined } })).toBeNull();
    // API가 센 수와 응답이 다르면 다른 곳이 막은 것이다.
    expect(ask({ host: { ...host, loginsThrottled: 30 } })).toBe(true);
    expect(ask({ host: { ...host, loginsThrottled: null } })).toBeNull();
    // 정상 부하 없이 잰 결과는 답이 아니다.
    expect(ask({ operations: { ...operations, renew: all('ok', 299) } })).toBeNull();
    expect(ask({ operations: { ...operations, renew: undefined } })).toBeNull();
  });

  it('공개 읽기가 인증을 10%와 50 ms 모두 넘게 늦추면 묻고, 재지 못한 작업이 있으면 못 잼이다', () => {
    const authenticated = (p95Ms: number) => ({
      'send-code': operation({ p95Ms: 400 }),
      login: operation({ p95Ms }),
      renew: operation({ p95Ms: 400 }),
    });
    const report = (before: number, ...steps: MeasuredStage['steps']) =>
      buildReport(
        [
          stage('journey-50', { operations: authenticated(before) }),
          stage('public-read', { steps }),
        ],
        aws(),
      );
    expect(finding(report(400, authenticated(450)), 'D-LT11')).toBe(false);
    expect(finding(report(400, authenticated(451)), 'D-LT11')).toBe(true);
    expect(finding(report(1_000, authenticated(1_100)), 'D-LT11')).toBe(false);
    expect(finding(report(400, authenticated(400), { login: operation() }), 'D-LT11')).toBeNull();
  });
});

describe('표', () => {
  it('판정과 묻는 조건, 무효 이유를 적는다', () => {
    const text = renderReport(
      buildReport([stage('journey-237'), stage('journey-237', {}, { completed: false })], aws()),
    );
    expect(text).toContain('| 1a CPU |');
    expect(text).toContain('단계가 끝까지 가지 않음');
    expect(text).toContain('안 걸림 (10.0%)');
    expect(text).toContain('login 140 ms');
    expect(text).toContain('| D-LT6 1 |');
  });

  it('단계마다 burst의 앞뒤와 CPU, 한 주소의 로그인 최대를 적는다', () => {
    const metrics = aws();
    metrics.series.push({
      ...series('reference', 'BurstCapacityPercentage', 300, 0),
      points: [55, 52, 49, 46].map((value, index) => ({ at: iso(index * 5), value })),
    });
    const { series: all } = metrics;
    const report = buildReport([stage('journey-237')], {
      series: all.filter((_, index) => index !== 3),
    });
    expect(report.stages[0]?.resources).toMatchObject({
      burstStartPercent: 55,
      burstEndPercent: 49,
      databaseCpuPercent: 10,
    });
    expect(renderReport(report)).toContain('55.0% → 49.0%');
  });

  it('요청이 아닌 사건을 결과마다 적는다', () => {
    const events = { 'mail-arrival': { timeout: 3 } };
    expect(renderReport(buildReport([stage('journey-50', { events })], aws()))).toMatch(
      /-journey-50 \| mail-arrival \| timeout 3 \|/u,
    );
  });

  it('단계 표에 없는 이름은 거절한다', () => {
    expect(Object.keys(STAGES)).not.toContain('none');
    expect(() => buildReport([stage('none')], aws())).toThrow('none');
  });
});
