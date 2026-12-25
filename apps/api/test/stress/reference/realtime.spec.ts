import { describe, expect, it } from 'vitest';

import { databaseWaitShare } from './judge.mjs';
import { parseK6Lines } from './measure.mjs';
import { lightMixReasons, measureRealtime } from './realtime.mjs';

const START = Date.parse('2027-01-05T03:00:00Z');
const at = (seconds: number) => START + seconds * 1_000;
const iso = (seconds: number) => new Date(at(seconds)).toISOString();
const PACE = { loginsPerSecond: 4, notificationSeconds: 120 };
const TYPES = [
  'api_realtime_connection_closes_total',
  'api_realtime_connection_judgment_duration_seconds',
  'api_realtime_connection_recheck_duration_seconds',
  'api_realtime_rejections_total',
  'process_cpu_seconds_total',
];
const typeLines = Object.fromEntries(TYPES.map((name) => [`# TYPE ${name}`, null]));
const api = (seconds: number, connected: number, more: Record<string, number> = {}) => ({
  ...typeLines,
  process_cpu_seconds_total: 10 + seconds,
  api_realtime_connected_sockets: connected,
  api_realtime_listen_connected: 1,
  api_background_job_lock_held: 1,
  'api_prisma_pool_connections{state="total"}': 9,
  ...more,
});
const sample = (seconds: number, ...values: [number, Record<string, number | null>][]) => ({
  source: 'reference',
  at: iso(seconds),
  api: values.find(([, own]) => Object.keys(own).length)?.[1] ?? {},
  apis: values.map(([container, own]) => ({ container, values: own })),
});
const every5 = (from: number, to: number) =>
  Array.from({ length: (to - from) / 5 + 1 }, (_, index) => from + index * 5);
const arrival = (seconds: number, ms: number, member = '0', connection = '1') => ({
  at: at(seconds) + ms,
  ms,
  member,
  connection,
});
const connection = (seconds: number, event: string, member = '0', number = '1', reason = '') => ({
  at: at(seconds),
  event,
  reason,
  member,
  connection: number,
});
const statement = (query: string, role: string, calls: number, totalMs: number) => ({
  queryid: query,
  role,
  query,
  calls,
  totalMs,
});
const CLAIM = 'WITH picked AS ( SELECT "id" FROM "NotificationOutboxEvent" ) UPDATE';
const NOTIFY = 'WITH _ AS ( SELECT pg_notify($1, $2) ) SELECT $3::int AS "notified" FROM _';
const ADAPTER = 'SELECT pg_notify($1, $2)';
const statements = {
  before: [
    statement(CLAIM, 'dormduri_api', 10, 100),
    // 같은 query는 role이 달라도 queryid가 같다.
    statement(NOTIFY, 'migration_owner', 40, 80),
    statement(ADAPTER, 'dormduri_api', 5, 50),
  ],
  after: [
    statement(CLAIM, 'dormduri_api', 110, 1_100),
    statement('INSERT INTO "NotificationOutboxEvent" (y)', 'migration_owner', 100, 9_000),
    statement(NOTIFY, 'migration_owner', 140, 280),
    statement(NOTIFY, 'dormduri_api', 3, 6),
    statement(ADAPTER, 'dormduri_api', 105, 550),
  ],
};
const written = (from: number, to: number, count = 1) =>
  Object.fromEntries(
    Array.from({ length: to - from }, (_, index) => [String(at(from + index) / 1_000), count]),
  );
const base = {
  // 회원 40명: 붙는 시간은 40초, 정한 알림은 3초에 1건이다.
  members: 40,
  pace: PACE,
  startedAt: START,
  window: { from: START, to: at(300) },
  k6: { requests: [], arrivals: [], connections: [] },
  samples: every5(0, 300).map((second) => sample(second, [1, api(second, 40)])),
  statements,
  notifications: { written: written(0, 300), failed: 0, clock: { beforeMs: 3, afterMs: -2 } },
};
const measure = (change: object = {}) => measureRealtime({ ...base, ...change });

describe('k6 원출력의 회원 줄', () => {
  it('도착과 연결의 사건을 읽는다', async () => {
    const output = await parseK6Lines([
      'metric_name,timestamp,metric_value,check,extra_tags,metadata',
      'arrival_ms,1500,340,,connection=2&member=7,',
      'connection,1600,1,,connection=2&event=lost&member=7&reason=socket-closed,',
      'connection,1700,1,,connection=3&event=opened&member=7&reason=,',
    ]);
    expect(output.arrivals).toEqual([{ at: 1_500, ms: 340, member: '7', connection: '2' }]);
    expect(output.connections).toEqual([
      { at: 1_600, event: 'lost', reason: 'socket-closed', member: '7', connection: '2' },
      { at: 1_700, event: 'opened', reason: '', member: '7', connection: '3' },
    ]);
  });
});

describe('도착 지연', () => {
  it('붙는 시간과 끝 30초에 쓴 알림은 쓴 수와 받은 수 둘 다에서 뺀다', () => {
    const { arrivals } = measure({
      k6: {
        ...base.k6,
        arrivals: [
          // 쓴 때로 고른다. 붙는 시간에 쓴 것은 그 뒤에 와도 세지 않고, 끝 30초 전에 쓴 것은 그 안에 와도 센다.
          arrival(39, 5_000),
          arrival(40, 100),
          arrival(269, 2_000),
          arrival(270, 5),
          arrival(299, 5),
        ],
      },
    });
    expect(arrivals).toMatchObject({ written: 230, received: 2, maxMs: 2_000 });
  });

  it('15초 이상은 신호 유실 후보이고, 1초 넘은 비율은 쓴 수로 나눈다', () => {
    const { arrivals } = measure({
      k6: {
        ...base.k6,
        arrivals: [1_000, 1_001, 14_999, 15_000].map((ms, index) => arrival(50 + index, ms)),
      },
    });
    expect(arrivals).toMatchObject({ late: 1, overSecond: 3 });
    expect(arrivals.overSecondRatio).toBeCloseTo(3 / 230);
  });

  it('쓴 수를 읽지 못하면 0이 아니라 null이고 시계 차이는 그대로 적는다', () => {
    expect(measure().clock).toEqual({ beforeMs: 3, afterMs: -2 });
    const { arrivals, clock, writtenRatio } = measure({ notifications: null });
    expect(arrivals).toMatchObject({ written: null, overSecondRatio: null });
    expect(clock).toBeNull();
    expect(writtenRatio).toBeNull();
  });
});

describe('섞음이 정한 양에 닿았는지', () => {
  const connected = (short: number, count: number) =>
    measure({
      samples: every5(0, 300).map((second, index) =>
        // 붙는 시간(40초)의 표본 여덟은 세지 않는다. 그 뒤는 53개다.
        sample(second, [1, api(second, second < 40 ? 0 : index - 8 < count ? short : 40)]),
      ),
    });

  it('붙는 동안의 표본은 세지 않는다', () => {
    expect(connected(40, 0).shortSampleRatio).toBe(0);
  });

  it('회원의 95%보다 적게 붙은 표본의 비율을 낸다', () => {
    expect(connected(38, 53).shortSampleRatio).toBe(0);
    expect(connected(37, 5).shortSampleRatio).toBeCloseTo(5 / 53);
  });

  it('10%를 넘거나, 알림이 95%보다 적거나, 읽지 못하면 무효다', () => {
    const light = (change: object) =>
      lightMixReasons({
        shortSampleRatio: 0.1,
        writtenRatio: 0.95,
        connectionProblems: 0,
        ...change,
      });
    expect(light({})).toEqual([]);
    expect(light({ shortSampleRatio: 0.101 })).toEqual([
      '회원의 연결이 정한 수보다 적음(부하 도구: 회원이 붙지 않음)',
    ]);
    expect(light({ shortSampleRatio: 0.101, connectionProblems: 4 })).toEqual([
      '회원의 연결이 정한 수보다 적음(API: ticket·연결 실패 4번)',
    ]);
    expect(light({ writtenRatio: 0.949 })).toEqual([
      '쓴 알림이 정한 수의 95%보다 적음(부하 도구: 알림을 만드는 명령)',
    ]);
    expect(light({ shortSampleRatio: null, writtenRatio: null })).toEqual([
      '회원의 연결 수를 읽지 못함',
      '쓴 알림 수를 읽지 못함',
    ]);
  });

  it('쓴 알림의 비율은 붙는 시간 뒤의 정한 수로 나눈다', () => {
    // 230초에 40명이 120초마다 1건이면 76.7건이다.
    const every3 = Object.fromEntries(
      Object.entries(written(0, 300)).filter((_, index) => index % 3 === 0),
    );
    const { writtenRatio } = measure({ notifications: { ...base.notifications, written: every3 } });
    expect(writtenRatio).toBeCloseTo(76 / (230 / 3), 5);
  });

  it('연결 문제는 열리지 못했거나 끊긴 연결과 받지 못한 ticket의 수다', () => {
    const { connectionProblems, losses, failures } = measure({
      k6: {
        ...base.k6,
        requests: [
          { at: at(50), ms: 5, operation: 'member-ticket', outcome: 'limited' },
          { at: at(51), ms: 5, operation: 'member-ticket', outcome: 'ok' },
          { at: at(52), ms: 5, operation: 'member-unread', outcome: 'error' },
        ],
        connections: [
          connection(50, 'attempt'),
          connection(51, 'opened'),
          connection(60, 'lost', '0', '1', 'socket-closed'),
          connection(61, 'failed', '1', '1', 'socket-error'),
        ],
      },
    });
    expect(connectionProblems).toBe(3);
    expect(losses).toEqual({ 'socket-closed': 1 });
    expect(failures).toEqual({ 'socket-error': 1 });
  });
});

describe('DB 연결을 쥔 실시간 몫', () => {
  const samples = [
    [0, 0],
    [300, 1],
  ].map(([second = 0, done = 0]) =>
    sample(second, [
      1,
      api(second, 40, {
        'api_realtime_connection_judgment_duration_seconds_sum{outcome="success"}': 2 + done * 0.5,
        'api_realtime_connection_recheck_duration_seconds_sum{outcome="success"}': 1 + done * 0.25,
        'api_realtime_connection_recheck_duration_seconds_count{outcome="success"}': 10 + done * 5,
        'api_realtime_connection_recheck_duration_seconds_bucket{outcome="success",le="0.05"}':
          10 + done * 4,
        'api_realtime_connection_recheck_duration_seconds_bucket{outcome="success",le="0.1"}':
          10 + done * 5,
        'api_realtime_connection_recheck_duration_seconds_bucket{outcome="success",le="+Inf"}':
          10 + done * 5,
      }),
    ]),
  );

  it('발행기 query의 시간과 호출마다 왕복 2 ms, 연결 판정과 재검증의 시간을 더한다', () => {
    // 알림을 만드는 명령의 INSERT는 API의 연결이 아니다.
    expect(measure({ samples }).heldSeconds).toBeCloseTo(1 + 100 * 0.002 + 0.5 + 0.25);
  });

  it('하나라도 읽지 못하면 null이고, 그러면 DB 대기 몫은 모름이다', () => {
    expect(measure({ samples: [] }).heldSeconds).toBeNull();
    const none = { before: [], after: [] };
    expect(measure({ samples, statements: none }).heldSeconds).toBeNull();
    const share = {
      seconds: 100,
      busyAverage: 1,
      waitingAverage: 0,
      idleBusyAverage: 0,
      apiRequestSeconds: 150,
      hashSeconds: 0,
      codeRequests: 0,
      otherHashQueued: 0,
      dispatcherSeconds: 10,
      crowdedRequestSeconds: 0,
    };
    // 실시간 몫을 빼지 않으면 '절반 이상'으로 잘못 읽는다. 위값에서는 빼지 않는다.
    expect(databaseWaitShare(share)).toMatchObject({ low: 0.6, share: '절반 이상' });
    expect(databaseWaitShare({ ...share, realtimeSeconds: 30 })).toMatchObject({
      low: 0.4,
      high: 100 / 150,
      share: '모름',
    });
    expect(databaseWaitShare({ ...share, realtimeSeconds: null })).toMatchObject({
      low: 0,
      high: 1,
      share: '모름',
    });
  });

  it('60초 재검증의 횟수·평균·p95가 드는 칸을 낸다', () => {
    expect(measure({ samples }).recheck).toEqual({
      count: 5,
      averageMs: 50,
      p95BucketSeconds: 0.1,
    });
  });

  it('NOTIFY 셋을 role로 나눠 수와 시간을 낸다', () => {
    expect(measure().notifies).toEqual({
      written: { calls: 100, totalMs: 200 },
      signals: { calls: 3, totalMs: 6 },
      adapter: { calls: 100, totalMs: 500 },
    });
    expect(measure({ statements: { before: [], after: [] } }).notifies).toBeNull();
  });

  it('runtime 역할이 쥔 DB 연결의 최댓값은 단계 전체의 DB 표본에서 읽고, 없으면 null이다', () => {
    const held = [5, 6, 4].map((idle, index) => ({
      source: 'database',
      at: iso(100 + index * 5),
      connections: {
        'dormduri_api/active': 1,
        'dormduri_api/idle': idle,
        'dormduri_migrator/idle': 1,
      },
    }));
    expect(measure({ samples: [...base.samples, ...held] }).runtimeRoleMax).toBe(7);
    expect(measure().runtimeRoleMax).toBeNull();
  });

  it('NOTIFY 대기열의 최댓값은 DB 표본에서 읽고, 없으면 null이다', () => {
    const queue = [0, 0.0002, 0].map((notifyQueue, index) => ({
      source: 'database',
      at: iso(100 + index * 5),
      notifyQueue,
      connections: {},
    }));
    expect(measure({ samples: [...base.samples, ...queue] }).notifyQueueMax).toBe(0.0002);
    expect(measure().notifyQueueMax).toBeNull();
  });
});

describe('API가 둘일 때', () => {
  const rollout = {
    switchStartedAt: iso(100),
    switchedAt: iso(105),
    stopStartedAt: iso(200),
    stoppedAt: iso(210),
  };
  const samples = every5(0, 300).map((second) =>
    second < 60
      ? sample(second, [1, api(second, 40)])
      : second <= 200
        ? sample(
            second,
            // 작업을 넘긴 옛 API는 지표에 답하지 않는다.
            [1, second < 90 ? api(second, 30) : {}],
            [2, api(second - 50, 10, { 'api_prisma_pool_connections{state="total"}': 4 })],
          )
        : sample(second, [2, api(second - 50, 40)]),
  );

  it('연결 수는 두 instance를 더하고 instance마다의 DB 연결을 따로 낸다', () => {
    const { shortSampleRatio, instances } = measure({ samples, rollout });
    expect(shortSampleRatio).toBe(0);
    expect(instances).toEqual([
      { container: 1, poolMax: 9, listenMax: 1, connectedMax: 40 },
      { container: 2, poolMax: 9, listenMax: 1, connectedMax: 40 },
    ]);
  });

  it('도중에 뜬 API가 첫 표본 전에 센 것도 더한다', () => {
    const closes = 'api_realtime_connection_closes_total{reason="session_ended"}';
    const counted = every5(0, 300).map((second) =>
      second < 60
        ? sample(second, [1, api(second, 40, { [closes]: 7 })])
        : sample(
            second,
            [1, api(second, 30, { [closes]: 9 })],
            [2, api(second - 50, 10, { [closes]: second < 200 ? 3 : 5 })],
          ),
    );
    expect(measure({ samples: counted }).closes).toEqual({ session_ended: 2 + 5 });
  });

  it('겹친 동안 runtime 역할로 쥔 DB 연결의 합은 DB 표본에서 읽고, 없으면 null이다', () => {
    const held = [
      [90, 20],
      [120, 12],
      [150, 13],
      [205, 18],
    ].map(([seconds, idle]) => ({
      source: 'database',
      at: iso(seconds!),
      connections: {
        'dormduri_api/active': 1,
        'dormduri_api/idle': idle,
        'dormduri_retention_worker/idle': 3,
      },
    }));
    expect(measure({ samples: [...samples, ...held], rollout }).overlap?.runtimeRoleMax).toBe(14);
    expect(measure({ samples, rollout }).overlap?.runtimeRoleMax).toBeNull();
  });

  it('겹친 동안 옛 API의 연결로 온 알림만 고른다', () => {
    const { overlap } = measure({
      samples,
      rollout,
      k6: {
        ...base.k6,
        connections: [
          connection(50, 'opened', '0', '1'),
          connection(120, 'opened', '1', '1'),
          connection(130, 'opened', '0', '2'),
        ],
        arrivals: [
          arrival(90, 40, '0', '1'),
          // 바꾸기 전에 써서 바꾼 뒤에 온 것은 겹친 동안의 알림이 아니다.
          arrival(104, 3_000, '0', '1'),
          arrival(110, 60, '0', '1'),
          arrival(125, 20, '1', '1'),
          arrival(140, 15_500, '0', '1'),
          arrival(141, 30, '0', '2'),
        ],
      },
    });
    expect(overlap).toMatchObject({
      seconds: 95,
      viaOldApi: { count: 2, maxMs: 15_500, late: 1 },
      viaNewApi: { count: 2, maxMs: 30, late: 0 },
    });
  });

  it('답하지 않는 API가 있는 표본으로는 연결된 수와 실시간 몫을 내지 않는다', () => {
    const { connectedLeast, heldSeconds } = measure({ samples, rollout });
    expect(connectedLeast).toBe(40);
    expect(heldSeconds).toBeNull();
    // API 하나가 한 번 답하지 못한 표본은 그 표본만 뺀다.
    const missed = base.samples.map((one, index) => (index === 30 ? sample(150, [1, {}]) : one));
    expect(measure({ samples: missed }).heldSeconds).not.toBeNull();
    expect(measure({ samples: missed }).connectedLeast).toBe(40);
  });

  it('다시 붙기: 막힌 비율, 모두 붙은 시간, 포기한 회원, 그동안의 목록 읽기를 낸다', () => {
    const request = (seconds: number, operation: string, outcome: string, ms = 10) => ({
      at: at(seconds),
      ms,
      operation,
      outcome,
    });
    const events = [
      ...['0', '1', '2'].flatMap((member) => [
        connection(50, 'opened', member, '1'),
        connection(201, 'lost', member, '1', 'socket-closed'),
      ]),
      connection(203, 'attempt', '0', '2'),
      connection(204, 'opened', '0', '2'),
      connection(203, 'attempt', '1', '2'),
      connection(203, 'failed', '1', '2', 'socket-error'),
      connection(212, 'attempt', '1', '3'),
      connection(213, 'opened', '1', '3'),
      connection(203, 'attempt', '2', '2'),
      connection(204, 'opened', '2', '2'),
      // 끊긴 적이 없는 회원이 늦게 처음 붙은 것은 다시 붙은 것이 아니다.
      connection(220, 'opened', '3', '1'),
    ];
    const requests = [
      request(100, 'member-ticket', 'limited'),
      request(202, 'member-ticket', 'ok'),
      request(202, 'member-ticket', 'ok'),
      request(202, 'member-ticket', 'limited'),
      request(210, 'member-ticket', 'ok'),
      request(100, 'member-notifications', 'error'),
      request(205, 'member-notifications', 'ok', 100),
      request(206, 'member-notifications', 'limited', 5),
    ];
    const reconnect = (connections = events) =>
      measure({ samples, rollout, k6: { requests, arrivals: [], connections } }).reconnect;
    expect(reconnect()).toMatchObject({
      lost: 3,
      tickets: { count: 4, blocked: 1 },
      attempts: { count: 4, blocked: 1 },
      reasons: { 'socket-error': 1 },
      reconnected: 3,
      allReconnectedSeconds: 13,
      gaveUp: 0,
      list: { count: 2, okRatio: 0.5, p95Ms: 100 },
    });
    const without = events.filter(({ connection: number }) => number !== '3');
    expect(reconnect([...without, connection(290, 'gave-up', '1', '2')])).toMatchObject({
      reconnected: 2,
      allReconnectedSeconds: null,
      gaveUp: 1,
    });
  });

  it('보낼 곳을 바꾸지 못했으면 겹친 값과 다시 붙기 값이 없다', () => {
    const { overlap, reconnect } = measure({ samples, rollout: { problem: 'too late' } });
    expect(overlap).toBeNull();
    expect(reconnect).toBeNull();
  });
});
