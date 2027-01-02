import { describe, expect, it } from 'vitest';

import {
  cpuPercentPeak,
  dispatcherSeconds,
  idleBusyAverage,
  increase,
  measureStage,
  parseK6Lines,
  percentile,
} from './measure.mjs';

const START = Date.parse('2027-01-05T03:00:00Z');
const WINDOW = { from: START, to: START + 60_000 };
const iso = (seconds: number) => new Date(START + seconds * 1_000).toISOString();
const every5 = Array.from({ length: 13 }, (_, index) => index * 5);

const TYPES = [
  'api_http_requests_total',
  'api_http_request_duration_seconds',
  'api_prisma_transaction_retries_total',
  'api_auth_session_renewals_total',
  'api_auth_login_password_verify_duration_seconds',
  'api_auth_password_hash_duration_seconds',
  'api_auth_password_hash_admission_total',
  'process_cpu_seconds_total',
];
const typeLines = Object.fromEntries(TYPES.map((name) => [`# TYPE ${name}`, null]));
const post = (route: string) =>
  `method="POST",route="${route}",status_class="2xx",env="production"`;

/** 60초 동안 고르게 느는 API 표본. rate는 끝 값이다. */
const reference = (seconds: number, totals: Record<string, number> = {}, more = {}) => ({
  source: 'reference',
  at: iso(seconds),
  cpu: { total: 1_000 + seconds * 200, idle: 1_000 + seconds * 100, steal: 0 },
  memoryKiB: { total: 4_000_000, available: 2_000_000, swapFree: 0 },
  containers: { api: { state: 'running', memoryBytes: 1, cpuMicroseconds: 1, oomKills: 0 } },
  api: {
    ...typeLines,
    process_cpu_seconds_total: 10 + seconds,
    process_resident_memory_bytes: 100 + seconds,
    nodejs_heap_size_used_bytes: 200 - seconds,
    nodejs_eventloop_lag_p99_seconds: 0.01,
    'api_prisma_pool_connections{state="total"}': 0,
    'api_prisma_pool_connections{state="waiting"}': 0,
    ...Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [key, 5 + (value * seconds) / 60]),
    ),
    ...more,
  },
});
const database = (seconds: number, active: number, deadlocks = 0) => ({
  source: 'database',
  at: iso(seconds),
  connections: {
    'dormduri_api/active': active,
    'dormduri_api/idle in transaction': 1,
    'dormduri_api/idle': 3,
    'dormduri_load_sampler/active': 1,
  },
  database: { deadlocks },
});
const load = (seconds: number, idlePerSecond = 50) => ({
  source: 'load',
  at: iso(seconds),
  cpu: { total: 1_000 + seconds * 200, idle: 1_000 + seconds * idlePerSecond, steal: 0 },
});
const request = (seconds: number, operation: string, ms: number, outcome = 'ok') => ({
  at: START + seconds * 1_000,
  operation,
  ms,
  outcome,
});
const empty = { requests: [], events: [], codeWaits: [], loginWaits: [], dropped: 0 };
const statements = {
  before: [
    { queryid: '1', calls: 10, totalMs: 1_000, query: 'UPDATE "AuthMailOutboxEvent" SET x' },
  ],
  after: [
    { queryid: '1', calls: 110, totalMs: 1_800, query: 'UPDATE "AuthMailOutboxEvent" SET x' },
    { queryid: '2', calls: 50, totalMs: 9_000, query: 'INSERT INTO "AuthMailOutboxEvent" (y)' },
    { queryid: '3', calls: 50, totalMs: 9_000, query: 'SELECT 1' },
  ],
};

describe('k6 원출력 읽기', () => {
  it('요청·사건·보내지 못한 반복·code 대기를 나눠 읽는다', async () => {
    const header = 'metric_name,timestamp,metric_value,check,extra_tags,metadata';
    const output = await parseK6Lines([
      header,
      'operation_ms,1000,12.5,,operation=login&outcome=ok&slot=3&phase=attack,',
      'outcome,2000,1,,operation=mail-arrival&outcome=timeout,',
      'dropped_iterations,3000,4,,,',
      'code_wait_ms,4000,900,,operation=send-code,',
      'login_wait_ms,4500,61000,,,',
      'http_reqs,1000,1,,operation=login,',
    ]);
    expect(output.requests).toEqual([
      { at: 1_000, ms: 12.5, operation: 'login', outcome: 'ok', slot: '3', phase: 'attack' },
    ]);
    expect(output.events).toEqual([{ at: 2_000, operation: 'mail-arrival', outcome: 'timeout' }]);
    expect(output.dropped).toBe(4);
    expect(output.codeWaits).toEqual([900]);
    expect(output.loginWaits).toEqual([61_000]);
  });

  it('열 이름이 다르면 멈춘다', async () => {
    await expect(parseK6Lines(['a,b', 'x,y'])).rejects.toThrow('k6 CSV');
  });
});

describe('값의 차이', () => {
  const samples = [
    reference(0, { 'x_total{a="1"}': 60, 'x_total{a="2"}': 6 }),
    reference(60, { 'x_total{a="1"}': 60, 'x_total{a="2"}': 6 }),
  ];

  it('label로 고른 series의 차이를 더한다', () => {
    const known = samples.map((sample) => ({
      ...sample,
      api: { ...sample.api, '# TYPE x_total': null },
    }));
    expect(increase(known, 'x_total')).toBe(66);
    expect(increase(known, 'x_total', ({ a }) => a === '2')).toBe(6);
    expect(increase(known, 'x_total', ({ a }) => a === 'none')).toBe(0);
  });

  it('API가 내지 않는 이름은 0이 아니라 null이다', () => {
    expect(increase(samples, 'gone_total')).toBeNull();
  });

  it('표본이 하나이거나 중간에 API가 다시 시작했으면 null이다', () => {
    expect(increase(samples.slice(0, 1), 'x_total')).toBeNull();
    const restarted = [
      reference(0),
      reference(30, {}, { process_cpu_seconds_total: 1 }),
      reference(60),
    ];
    expect(increase(restarted, 'api_http_requests_total')).toBeNull();
  });

  it('CPU는 1분 평균의 최댓값이고 1분이 안 되면 null이다', () => {
    expect(cpuPercentPeak(every5.map((second) => load(second)))).toBe(75);
    expect(cpuPercentPeak([load(0), load(30)])).toBeNull();
  });

  it('발송기 몫은 INSERT를 뺀 outbox query의 시간과 호출마다 왕복 2 ms다', () => {
    expect(dispatcherSeconds(statements.before, statements.after)).toBeCloseTo(0.8 + 100 * 0.002);
    expect(dispatcherSeconds([], [])).toBeNull();
  });

  it('percentile은 가장 가까운 순위의 값이다', () => {
    const values = Array.from({ length: 100 }, (_, index) => index + 1);
    expect(percentile(values, 0.95)).toBe(95);
    expect(percentile([], 0.95)).toBeNull();
  });
});

describe('단계 측정', () => {
  const totals = {
    [`api_http_request_duration_seconds_sum{${post('/auth/login')}}`]: 30,
    [`api_http_request_duration_seconds_count{${post('/auth/login')}}`]: 100,
    [`api_http_request_duration_seconds_sum{${post('/auth/send-signup-code')}}`]: 20,
    [`api_http_request_duration_seconds_count{${post('/auth/send-signup-code')}}`]: 40,
    ['api_http_request_duration_seconds_sum{method="GET",route="/internal/metrics"}']: 99,
    [`api_http_requests_total{${post('/auth/login')}}`]: 100,
    [`api_http_requests_total{${post('/auth/send-signup-code')}}`]: 40,
    ['api_auth_login_password_verify_duration_seconds_sum{kind="real"}']: 10,
    ['api_auth_login_password_verify_duration_seconds_count{kind="real"}']: 100,
    ['api_auth_password_hash_duration_seconds_sum{operation="login_verify"}']: 8,
    ['api_auth_password_hash_duration_seconds_sum{operation="signup_hash"}']: 4,
    ['api_auth_password_hash_admission_total{operation="signup_hash",outcome="queued"}']: 3,
    ['api_auth_password_hash_admission_total{operation="login_verify",outcome="queued"}']: 50,
    ['api_prisma_transaction_retries_total{outcome="retry"}']: 2,
    ['api_auth_session_renewals_total{outcome="stale"}']: 1,
    ['api_auth_session_renewals_total{outcome="reused"}']: 2,
    ['api_auth_session_renewals_total{outcome="renewed"}']: 30,
  };
  const samples = [
    ...every5.map((second) => reference(second, totals)),
    ...every5.map((second) => database(second, second === 30 ? 4 : 1, second === 60 ? 1 : 0)),
    ...every5.map((second) => load(second)),
  ];
  const requests = [
    request(10, 'login', 400),
    request(28, 'login', 600),
    request(32, 'login-wrong', 200, 'rejected'),
    request(50, 'send-code', 500),
    request(51, 'renew', 100),
    request(52, 'sessions', 100, 'error'),
    request(53, 'sessions', 100, 'timeout'),
    request(70, 'login', 9_999),
  ];
  const measured = measureStage({
    window: WINDOW,
    k6: { ...empty, requests, dropped: 2 },
    samples,
    statements,
    idleBusyAverage: 0.5,
  });

  it('구간 밖 요청을 빼고 작업마다 센다', () => {
    expect(measured.seconds).toBe(60);
    expect(measured.operations.login).toMatchObject({ count: 2, averageMs: 500, p95Ms: 600 });
    expect(measured.operations['login-wrong']?.outcomes).toEqual({ rejected: 1 });
  });

  it('DB 대기 몫의 재료를 만든다', () => {
    expect(measured.share).toMatchObject({
      seconds: 60,
      idleBusyAverage: 0.5,
      apiRequestSeconds: 50,
      hashSeconds: 14,
      codeRequests: 40,
      otherHashQueued: 3,
      waitingAverage: null,
    });
    // 쓰는 중 연결은 active와 idle in transaction의 합이다.
    expect(measured.share.busyAverage).toBeCloseTo(2 + 3 / 13);
    // 연결이 5인 30초 표본의 앞뒤 5초에 끝난 두 요청
    expect(measured.share.crowdedRequestSeconds).toBeCloseTo(0.8);
  });

  it('표본 role을 뺀 연결 수를 낸다', () => {
    expect(measured.connections[0]).toEqual({ at: START, busy: 2, total: 5 });
  });

  it('pool gauge가 갱신되는 판이면 대기 수의 평균을 낸다', () => {
    const live = every5.map((second) =>
      reference(second, totals, {
        'api_prisma_pool_connections{state="total"}': 6,
        'api_prisma_pool_connections{state="waiting"}': 2,
      }),
    );
    const { share } = measureStage({
      window: WINDOW,
      k6: empty,
      samples: live,
      statements,
      idleBusyAverage: 0,
    });
    expect(share.waitingAverage).toBe(2);
  });

  describe('pool 대기 가운데 같은 때 DB가 연결 대부분의 query를 실행하던 몫', () => {
    type DatabaseSample = ReturnType<typeof database>;
    const shareWith = (databaseAt: (second: number) => object[]) =>
      measureStage({
        window: WINDOW,
        k6: empty,
        samples: every5.flatMap((second) => [
          reference(second, totals, {
            'api_prisma_pool_connections{state="total"}': 6,
            'api_prisma_pool_connections{state="waiting"}': 13,
          }),
          ...databaseAt(second),
        ]),
        statements,
        idleBusyAverage: 0,
      }).share;
    const held = (sample: DatabaseSample, count: number) => ({
      ...sample,
      connections: { ...sample.connections, 'dormduri_api/idle in transaction': count },
    });

    it('연결 다섯 이상에서 실행하던 표본과 같은 때의 대기만 센다', () => {
      const at30 = (active: number) =>
        shareWith((second) => [database(second, second === 30 ? active : 1)]);
      expect(at30(4)).toMatchObject({ waitingAverage: 13, databaseWaitingAverage: 0 });
      // 표본 열셋 가운데 30초의 하나. 바로 앞뒤의 25·35초에는 DB가 일하지 않았다.
      expect(at30(5).waitingAverage).toBe(13);
      expect(at30(5).databaseWaitingAverage).toBeCloseTo(1);
    });

    it('API가 쥔 채 쉬는 연결은 DB가 일하는 것으로 세지 않는다', () => {
      const share = shareWith((second) => [held(database(second, 1), 6)]);
      expect(share).toMatchObject({ waitingAverage: 13, databaseWaitingAverage: 0 });
    });

    it('DB 표본이 없거나 읽지 못한 때의 대기는 DB 몫으로 세지 않는다', () => {
      const only30 = shareWith((second) => (second === 30 ? [database(second, 5)] : []));
      // 25·30·35초. 5초보다 먼 때의 표본으로는 말하지 않는다.
      expect(only30.databaseWaitingAverage).toBeCloseTo(3);
      const unread = shareWith((second) => [
        second === 30
          ? database(second, 5)
          : { source: 'database', at: iso(second), error: 'timeout' },
      ]);
      expect(unread.databaseWaitingAverage).toBeCloseTo(1);
    });
  });

  it('쓰기 작업의 API 평균과 hash 평균을 낸다', () => {
    const login = measured.writes.find(({ operation }) => operation === 'login');
    expect(login).toMatchObject({ count: 2, p95Ms: 600, routeAverageMs: 400 });
    expect(login?.apiAverageMs).toBeCloseTo(300);
    expect(login?.hashAverageMs).toBeCloseTo(100);
    const code = measured.writes.find(({ operation }) => operation === 'send-code');
    expect(code).toMatchObject({ hashAverageMs: 0 });
    expect(code?.apiAverageMs).toBeCloseTo(500);
    // 요청이 없던 작업은 값이 없는 채로 남아 판정기가 '못 잼'으로 낸다.
    expect(measured.writes.find(({ operation }) => operation === 'login-lock')).toMatchObject({
      count: 0,
      p95Ms: null,
    });
  });

  it('충돌과 쓰기 요청 수를 센다', () => {
    expect(measured.conflicts).toEqual({
      retries: 2,
      exhausted: 0,
      deadlocks: 1,
      renewalConflicts: 3,
      writes: 140,
    });
  });

  it('hash를 부르지 않는 요청의 온전한 1분 값을 낸다', () => {
    expect(measured.minutes).toEqual([{ count: 4, failed: 2, p95Ms: 500 }]);
  });

  it('정한 제한 시험이 아닌 429와 보내지 못한 반복을 무효 조건에 넣는다', () => {
    const limited = measureStage({
      window: WINDOW,
      k6: {
        ...empty,
        requests: [request(1, 'login', 5, 'limited'), request(2, 'limit-short', 5, 'limited')],
        dropped: 2,
      },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    expect(limited.validity).toMatchObject({
      limitedJourneyRequests: 1,
      droppedIterations: 2,
      sampleGaps: 0,
      loadCpuMaxPercent: 75,
    });
  });

  it('표본이 없으면 0이 아니라 null이나 빈 값이다', () => {
    const missing = measureStage({
      window: { from: START, to: START + 61_000 },
      k6: empty,
      samples: [],
      statements: { before: [], after: [] },
      idleBusyAverage: null,
    });
    expect(missing.connections).toEqual([]);
    expect(missing.share.busyAverage).toBeNull();
    expect(missing.share.apiRequestSeconds).toBeNull();
    expect(missing.conflicts.writes).toBeNull();
    expect(missing.validity.loadCpuMaxPercent).toBeNull();
    expect(missing.validity.sampleGaps).toBe(3);
  });

  it('memory와 host 값을 낸다', () => {
    expect(measured.memory).toMatchObject({
      rssPeakBytes: 160,
      heapPeakBytes: 200,
      heapLastMinuteBytes: 140,
    });
    expect(measured.host.cpuPeakPercent).toBe(50);
    expect(measured.host.apiCpuPercent).toBe(100);
  });

  it('한 주소가 60초와 600초 창에 보낸 가장 많은 로그인을 센다', () => {
    const logins = [
      ...[0, 60, 61, 120].map((second) => ({ ...request(second, 'login', 100), slot: '3' })),
      ...[1, 2, 400].map((second) => ({ ...request(second, 'login-wrong', 100), slot: '4' })),
      ...[1, 2, 3, 4, 5].map((second) => ({ ...request(second, 'login-page', 100), slot: '3' })),
    ];
    const { host } = measureStage({
      window: { from: START, to: START + 600_000 },
      k6: { ...empty, requests: logins },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    expect(host).toMatchObject({ loginsPerMinutePeak: 2, loginsPerTenMinutesPeak: 4 });
  });

  it('한도 key는 session 없는 요청이면 주소와 API 경로의 짝이고 로그인은 셋, session을 실은 요청은 요청마다 하나와 주소 상한 하나다', () => {
    const at = (path: string, slot: string) => ({ ...request(1, 'x', 5), path, slot });
    const { host } = measureStage({
      window: WINDOW,
      k6: {
        ...empty,
        requests: [
          at('/login', '1'),
          at('/api/legal/documents/active-bundle', '1'),
          ...['1', '1', '2'].map((slot) => at('/api/auth/login', slot)),
          ...['1', '1'].map((slot) => at('/api/auth/sessions', slot)),
          ...['1', '1'].map((slot) => at('/api/auth/change-password', slot)),
        ],
      },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    // 비밀번호 변경은 session마다의 시도 제한이 하나 더 든다.
    expect(host.throttleKeys).toBe(3 + 3 + 2 + 2 + 2 + 1);
  });

  it('사건을 결과마다 세고 로그인까지 기다린 시간과 API가 센 제한을 낸다', () => {
    const throttled = every5.map((second) =>
      reference(
        second,
        { 'api_auth_login_throttle_total{scope="ip_burst"}': 2 },
        {
          '# TYPE api_auth_login_throttle_total': null,
        },
      ),
    );
    const { events, host } = measureStage({
      window: WINDOW,
      k6: {
        ...empty,
        requests: [request(1, 'limit-short', 5, 'limited'), request(2, 'send-code', 5, 'limited')],
        events: ['ok', 'ok', 'error'].map((outcome) => ({
          at: START,
          operation: 'limit-short-last-retry-after',
          outcome,
        })),
        loginWaits: [100, 61_000],
      },
      samples: throttled,
      statements,
      idleBusyAverage: 0,
    });
    expect(events).toEqual({ 'limit-short-last-retry-after': { ok: 2, error: 1 } });
    expect(host).toMatchObject({
      loginWaitP95Ms: 61_000,
      loginsLimited: 1,
      loginsThrottled: 2,
    });
    expect(measured.host.loginsThrottled).toBeNull();
    expect(measured.host.loginWaitP95Ms).toBeNull();
  });

  it('로그인 화면은 로그인으로 세지 않는다', () => {
    const { host } = measureStage({
      window: WINDOW,
      k6: {
        ...empty,
        requests: [
          { ...request(1, 'shared-page', 5), slot: '3' },
          { ...request(2, 'shared-page', 5, 'limited'), slot: '3' },
          { ...request(3, 'shared-login', 5, 'limited'), slot: '3' },
          { ...request(4, 'restart-login', 5), slot: '3' },
        ],
      },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    expect(host).toMatchObject({ loginsPerMinutePeak: 2, loginsLimited: 1 });
  });

  it('회원의 요청은 로그인이나 기준 5의 요청으로 세지 않고, 한도에 걸리면 무효로 센다', () => {
    const member = (more = {}) =>
      measureStage({
        window: WINDOW,
        k6: {
          ...empty,
          requests: [
            { ...request(1, 'member-renew', 900, 'limited'), slot: '3' },
            { ...request(2, 'member-ticket', 5, 'limited'), slot: '3' },
            { ...request(3, 'member-unread', 5, 'limited'), slot: '3' },
            { ...request(4, 'prepare-login', 5), slot: '3' },
          ],
        },
        samples,
        statements,
        idleBusyAverage: 0,
        ...more,
      });
    expect(member().host).toMatchObject({ loginsPerMinutePeak: 1, loginsLimited: 0 });
    expect(member().minutes).toEqual([{ count: 0, failed: 0, p95Ms: null }]);
    expect(member().validity.limitedJourneyRequests).toBe(3);
    // 한 주소 60명이 한꺼번에 다시 붙는 단계는 한도에 걸리는 것을 재는 단계다.
    expect(member({ memberLimitsExpected: true }).validity.limitedJourneyRequests).toBe(0);
  });

  it('회원의 session 갱신도 갱신 route의 평균에 든다', () => {
    const { writes } = measureStage({
      window: WINDOW,
      k6: { ...empty, requests: [request(1, 'renew', 100), request(2, 'member-renew', 300)] },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    expect(writes.find(({ operation }) => operation === 'renew')).toMatchObject({
      count: 1,
      p95Ms: 100,
      routeAverageMs: 200,
    });
  });

  it('회원이 읽는 API 경로는 회원 수만큼의 한도 key와 주소마다 상한 key 하나를 만든다', () => {
    const at = (path: string, slot: string) => ({ ...request(1, 'member-read', 5), path, slot });
    const { host } = measureStage({
      window: WINDOW,
      k6: {
        ...empty,
        requests: [
          ...['1', '1', '2'].map((slot) => at('/api/notifications/unread-count', slot)),
          at('/api/realtime/tickets', '1'),
          ...['1', '1', '2'].map((slot) => at('/api/notices', slot)),
          at('/api/legal/documents/active-bundle', '1'),
        ],
      },
      samples,
      statements,
      idleBusyAverage: 0,
      members: 5,
    });
    expect(host.throttleKeys).toBe(5 + 5 + 2 + 2);
  });

  it('알림을 만드는 명령의 연결은 전체 연결 수에서 뺀다', () => {
    const seeded = database(0, 1);
    const { connections } = measureStage({
      window: WINDOW,
      k6: empty,
      samples: [{ ...seeded, connections: { ...seeded.connections, 'dormduri_migrator/idle': 1 } }],
      statements,
      idleBusyAverage: 0,
    });
    expect(connections).toEqual([{ at: START, busy: 2, total: 5 }]);
  });

  it('저장된 뒤에 온 준비 요청의 429는 무효로 세지 않는다', () => {
    const limits = (events: { at: number; operation: string; outcome: string }[]) =>
      measureStage({
        window: WINDOW,
        k6: { ...empty, events, requests: [request(1, 'prepare-send-code', 5, 'limited')] },
        samples,
        statements,
        idleBusyAverage: 0,
      }).validity.limitedJourneyRequests;
    expect(limits([])).toBe(1);
    expect(limits([{ at: START, operation: 'stored-before-limit', outcome: 'ok' }])).toBe(0);
  });

  it('맞는 비밀번호의 로그인이 거부된 비율을 낸다', () => {
    const ratio = (requests: ReturnType<typeof request>[]) =>
      measureStage({
        window: WINDOW,
        k6: { ...empty, requests },
        samples,
        statements,
        idleBusyAverage: 0,
      }).validity.rejectedLoginRatio;
    expect(
      ratio([
        request(1, 'login', 5),
        request(2, 'login', 5, 'rejected'),
        request(3, 'login-wrong', 5, 'rejected'),
      ]),
    ).toBe(0.5);
    expect(ratio([])).toBe(0);
  });

  it('표본에 이름이 없는 memory 값은 0이 아니라 null이다', () => {
    const { memory, host } = measureStage({
      window: WINDOW,
      k6: empty,
      samples: every5.map((second) => ({
        ...reference(second),
        api: { ...typeLines, process_cpu_seconds_total: 10 + second },
      })),
      statements,
      idleBusyAverage: 0,
    });
    expect(memory).toEqual({ rssPeakBytes: null, heapPeakBytes: null, heapLastMinuteBytes: null });
    expect(host.eventLoopLagPeakSeconds).toBeNull();
  });

  it('구간 이름과 고르게 나눈 시간마다 작업을 나눠 센다', () => {
    const tagged = [
      { ...request(5, 'login', 100), phase: 'baseline' },
      { ...request(45, 'login', 300), phase: 'attack' },
    ];
    const { phases, steps } = measureStage({
      window: WINDOW,
      k6: { ...empty, requests: tagged },
      samples,
      statements,
      idleBusyAverage: 0,
      steps: 2,
    });
    expect(phases.baseline?.login?.p95Ms).toBe(100);
    expect(phases.attack?.login?.p95Ms).toBe(300);
    expect(steps.map(({ login }) => login?.p95Ms)).toEqual([100, 300]);
  });

  it('준비하지 못한 가상 사용자의 비율을 낸다', () => {
    const events = [
      { at: START, operation: 'prepared', outcome: 'ok' },
      { at: START, operation: 'prepared', outcome: 'error' },
    ];
    const { validity } = measureStage({
      window: WINDOW,
      k6: { ...empty, events },
      samples,
      statements,
      idleBusyAverage: 0,
    });
    expect(validity.unpreparedRatio).toBe(0.5);
  });

  it('쉬는 상태의 연결 평균을 낸다', () => {
    expect(idleBusyAverage(samples, WINDOW)).toBeCloseTo(2 + 3 / 13);
    expect(idleBusyAverage([], WINDOW)).toBeNull();
  });
});
