import { describe, expect, it } from 'vitest';

import { buildReport, measureRun, renderReport } from './report.mjs';

const START = Date.parse('2027-01-05T03:00:00Z');
const iso = (seconds: number) => new Date(START + seconds * 1_000).toISOString();
const every5 = Array.from({ length: 73 }, (_, index) => index * 5);
const TYPES = [
  'api_realtime_connection_closes_total',
  'api_realtime_connection_judgment_duration_seconds',
  'api_realtime_connection_recheck_duration_seconds',
  'api_realtime_rejections_total',
];
const values = (seconds: number, connected: number | null) => ({
  ...Object.fromEntries(TYPES.map((name) => [`# TYPE ${name}`, null])),
  process_cpu_seconds_total: seconds,
  ...(connected === null ? {} : { api_realtime_connected_sockets: connected }),
  api_realtime_listen_connected: 1,
  'api_prisma_pool_connections{state="total"}': 9,
});
const samplesOf = (connected: number | null, apis = [1], runtime = 14) =>
  every5.flatMap((seconds) => [
    {
      source: 'reference',
      at: iso(seconds),
      cpu: { total: 1_000 + seconds * 200, idle: 1_000 + seconds * 100, steal: 0 },
      api: values(seconds, connected),
      // 작업을 넘긴 옛 API는 지표에 답하지 않는다.
      apis: apis.map((container) => ({
        container,
        values:
          container < apis.length && seconds >= 90 && seconds <= 200
            ? {}
            : values(seconds, connected === null ? null : connected / apis.length),
      })),
    },
    {
      source: 'database',
      at: iso(seconds),
      connections: { 'dormduri_api/active': 1, 'dormduri_api/idle': runtime - 1 },
      notifyQueue: 0,
      database: { deadlocks: 0 },
    },
    {
      source: 'load',
      at: iso(seconds),
      cpu: { total: 1_000 + seconds * 200, idle: 1_000 + seconds * 190, steal: 0 },
    },
  ]);
const publisher = {
  queryid: '1',
  role: 'dormduri_api',
  query: 'UPDATE "NotificationOutboxEvent" SET x',
  calls: 0,
  totalMs: 0,
};
const written = Object.fromEntries(
  Array.from({ length: 360 }, (_, second) => [String(START / 1_000 + second), 2]),
);
const input = (stage: string, change: object = {}, record: object = {}) => ({
  record: {
    id: `01-${stage}`,
    stage,
    members: 237,
    pace: { loginsPerSecond: 4, notificationSeconds: 120 },
    startedAt: iso(0),
    from: iso(0),
    to: iso(360),
    completed: true,
    imagesMatch: true,
    rehearsal: false,
    ...record,
  },
  k6: {
    requests: [],
    events: [],
    codeWaits: [],
    loginWaits: [],
    dropped: 0,
    arrivals: [{ at: START + 200_340, ms: 340, member: '1', connection: '1' }],
    connections: [],
  },
  samples: samplesOf(237),
  statements: { before: [publisher], after: [{ ...publisher, calls: 1_000, totalMs: 4_000 }] },
  notifications: { written, failed: 0, clock: { beforeMs: 2, afterMs: 4 } },
  ...change,
});
const aws = {
  series: [
    {
      target: 'reference',
      metric: 'BurstCapacityPercentage',
      period: 300,
      points: [0, 300, 600].map((second) => ({ at: iso(second), value: 60 })),
    },
  ],
};
const reportOf = (...runs: ReturnType<typeof input>[]) =>
  buildReport(
    runs.map((run) => ({ record: run.record, measured: measureRun(run, 0) })),
    aws,
  );

describe('회원이 있는 단계의 보고', () => {
  it('정한 양을 채운 섞음은 유효하고 실시간 몫이 DB 대기 몫의 재료에 든다', () => {
    const [stage] = reportOf(input('journey-237')).stages;
    expect(stage?.invalid).toEqual([]);
    expect(measureRun(input('journey-237'), 0).share.realtimeSeconds).toBeCloseTo(4 + 2);
  });

  it('연결이나 알림이 모자란 섞음은 무효이고 그 판정은 못 잼이다', () => {
    const few = input('journey-237', { samples: samplesOf(200) });
    const [stage] = reportOf(few).stages;
    expect(stage?.invalid).toEqual(['회원의 연결이 정한 수보다 적음(부하 도구: 회원이 붙지 않음)']);
    expect(stage?.verdicts.connections?.verdict).toBe('못 잼');
    const silent = reportOf(input('journey-237', { notifications: null })).stages[0];
    expect(silent?.invalid).toEqual(['쓴 알림 수를 읽지 못함']);
  });

  it('API를 바꾸는 단계는 연결이 끊기는 것을 재므로 연결 수로 무효가 되지 않는다', () => {
    const rolled = input('two-apis', { samples: samplesOf(100, [1, 2]) });
    expect(reportOf(rolled).stages[0]?.invalid).toEqual([]);
  });

  it('회원이 없는 단계는 실시간 값이 없고 몫도 0이다', () => {
    const alone = measureRun(input('auth-237', { notifications: null }, { members: undefined }), 0);
    expect(alone.realtime).toBeNull();
    expect(alone.share.realtimeSeconds).toBe(0);
  });

  it('한 주소 다시 붙기 단계만 회원의 429를 무효로 세지 않는다', () => {
    const limited = {
      k6: {
        ...input('x').k6,
        requests: [{ at: START + 100_000, ms: 5, operation: 'member-ticket', outcome: 'limited' }],
      },
    };
    const reasons = (stage: string) => reportOf(input(stage, limited)).stages[0]?.invalid;
    expect(reasons('reconnect-60')).toEqual([]);
    expect(reasons('two-apis')).toEqual(['정상 섞음이 IP 제한에 걸림']);
  });
});

describe('실시간 값의 표', () => {
  const rollout = {
    switchStartedAt: iso(100),
    switchedAt: iso(105),
    stopStartedAt: iso(200),
    stoppedAt: iso(210),
  };
  const line = (text: string, name: string) =>
    text.split('\n').find((row) => row.startsWith(`| ${name} |`));

  it('잰 항목과 재지 못한 항목을 나눠 적는다', () => {
    const text = renderReport(
      reportOf(
        input('journey-237', { samples: samplesOf(237, [1], 7) }),
        input('two-apis', { samples: samplesOf(237, [1, 2]) }, { rollout }),
      ),
    );
    expect(line(text, '연결 유지(237명)')).toContain('| 잼 |');
    expect(line(text, '도착 지연')).toContain('p95 340 ms');
    expect(line(text, 'NOTIFY 대기열')).toContain('| 잼 |');
    expect(line(text, '한 API의 DB 연결')).toContain(
      '01-journey-237 1번 pool 9·LISTEN 1, runtime 역할의 연결 합 7 |',
    );
    expect(line(text, '두 API의 DB 연결')).toContain(
      '1번 pool 9·LISTEN 1, 2번 pool 9·LISTEN 1, 둘이 함께 있던 동안 runtime 역할의 연결 합 14 |',
    );
    expect(line(text, '한 주소 60명 다시 붙기')).toContain('| 못 잼 |');
  });

  it('실시간 값을 읽지 못했거나 단계가 무효이면 못 잼이다', () => {
    const unread = renderReport(reportOf(input('journey-237', { samples: samplesOf(null) })));
    for (const name of ['연결 유지(237명)', '도착 지연', 'NOTIFY 대기열', '한 API의 DB 연결'])
      expect(line(unread, name)).toContain('| 못 잼 |');
    // 새 API가 한 번도 답하지 않아 instance가 하나만 보인 단계다.
    const alone = input('two-apis', { samples: samplesOf(237) }, { rollout });
    expect(line(renderReport(reportOf(alone)), '두 API의 DB 연결')).toContain('| 못 잼 |');
  });

  it('한 API의 DB 연결은 API가 하나이고 DB가 센 값이 있을 때만 잼이다', () => {
    const two = input('journey-237', { samples: samplesOf(237, [1, 2], 7) });
    expect(line(renderReport(reportOf(two)), '한 API의 DB 연결')).toContain('| 못 잼 |');
    const one = input('journey-237', { samples: samplesOf(237, [1], 7) });
    const measured = measureRun(one, 0);
    const realtime = { ...measured.realtime!, runtimeRoleMax: null };
    const unread = buildReport([{ record: one.record, measured: { ...measured, realtime } }], aws);
    expect(line(renderReport(unread), '한 API의 DB 연결')).toContain('| 못 잼 |');
  });

  it('한 API의 pool 9, LISTEN 1, runtime 역할 합 7을 넘으면 넘었다고 적는다', () => {
    const budgetOf = (samples: readonly object[]) =>
      line(renderReport(reportOf(input('journey-237', { samples }))), '한 API의 DB 연결');
    expect(budgetOf(samplesOf(237, [1], 7))).not.toContain('예산을 넘음');
    expect(budgetOf(samplesOf(237, [1], 8))).toContain('합 8 (예산을 넘음)');
    const listening = samplesOf(237, [1], 7).map((sample) =>
      'apis' in sample
        ? {
            ...sample,
            apis: sample.apis!.map(({ container, values: own }) => ({
              container,
              values: { ...own, api_realtime_listen_connected: 2 },
            })),
          }
        : sample,
    );
    expect(budgetOf(listening)).toContain('LISTEN 2, runtime 역할의 연결 합 7 (예산을 넘음)');
  });

  it('한 API의 pool 9나 LISTEN 1, 두 API의 runtime 역할 합 14를 넘으면 넘었다고 적는다', () => {
    const crowded = input('two-apis', { samples: samplesOf(237, [1, 2], 15) }, { rollout });
    expect(line(renderReport(reportOf(crowded)), '두 API의 DB 연결')).toContain(
      '합 15 (예산을 넘음)',
    );
    const wide = samplesOf(237, [1, 2]).map((sample) =>
      'apis' in sample
        ? {
            ...sample,
            apis: sample.apis!.map(({ container, values: own }) => ({
              container,
              values: Object.keys(own).length
                ? { ...own, 'api_prisma_pool_connections{state="total"}': 10 }
                : own,
            })),
          }
        : sample,
    );
    const text = renderReport(reportOf(input('two-apis', { samples: wide }, { rollout })));
    expect(line(text, '두 API의 DB 연결')).toContain('예산을 넘음');
  });

  it('내 문의 목록이 빈 목록을 읽은 값임을 적는다', () => {
    expect(renderReport(reportOf(input('journey-237')))).toContain(
      '문의가 없는 회원이다. 내 문의 목록은 빈 목록을 읽은 값이다.',
    );
  });

  it('섞음이 재지 않는 것을 함께 적는다', () => {
    const text = renderReport(reportOf(input('journey-237')));
    expect(text).toContain('사용자 요청이 만드는 몫은 들어 있지 않다');
    expect(text).toContain('공지가 없는 DB');
    expect(text).toContain('연결 실패를 알리는 요청은 보내지 않는다');
  });
});
