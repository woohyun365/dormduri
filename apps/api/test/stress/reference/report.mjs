#!/usr/bin/env node
// 단계 결과를 모아 D-AP9 기준 다섯의 판정과 Owner에게 묻는 조건을 표로 낸다. 값의 뜻은 README.md '판정'에 있다.
//   report.mjs --results <results 디렉터리> [--aws <회차 전체의 지표 파일>] --out <디렉터리>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  databaseWaitShare,
  decideRepeats,
  invalidReasons,
  judgeConflicts,
  judgeConnections,
  judgeCpu,
  judgeCredit,
  judgeInstance,
  judgeWriteLatency,
} from './judge.mjs';
import { countsText, ms, orUnknown, percent, table } from './markdown.mjs';
import { idleBusyAverage, measureStage, readStage } from './measure.mjs';
import { realtimeSections } from './realtime-report.mjs';
import { lightMixReasons, measureRealtime } from './realtime.mjs';
import { PUBLIC_READ_STEPS, STAGES, paceOf } from './stages.js';

const CRITERIA = {
  cpu: '1a CPU',
  credit: '1b credit',
  connections: '2 연결',
  writes: '3 쓰기 지연',
  conflicts: '4 충돌',
  instance: '5 instance',
};
const FIVE_MINUTES_MS = 300_000;
const MIB = 1_048_576;
const API_MEMORY_BYTES = 1_408 * MIB;
/** hash 네 개가 heap 밖에서 쓰는 몫. */
const HASH_NATIVE_BYTES = 4 * 19 * MIB;
const LOGIN_LIMIT_TWICE = 60;
const HEAP_LEFT_BYTES = 10 * MIB;
const AUTHENTICATED = ['send-code', 'login', 'renew'];

const pointsOf = (aws, target, metric) =>
  aws?.series.find((series) => series.target === target && series.metric === metric)?.points;

/** 단계에 조금이라도 걸친 5분 칸의 host burst(%). */
function burstPoints(aws, { from, to }) {
  const start = Math.floor(Date.parse(from) / FIVE_MINUTES_MS) * FIVE_MINUTES_MS;
  return (pointsOf(aws, 'reference', 'BurstCapacityPercentage') ?? [])
    .filter(({ at }) => Date.parse(at) >= start && Date.parse(at) <= Date.parse(to))
    .map(({ value }) => value);
}

/** 기준의 단계는 아니지만 판정과 나란히 적는 값. */
function resourcesOf(aws, record, { host, memory }) {
  const burst = burstPoints(aws, record);
  const cpu = (pointsOf(aws, 'database', 'CPUUtilization') ?? [])
    .filter(({ at }) => at >= record.from && at <= record.to)
    .map(({ value }) => value);
  return {
    ...host,
    rssPeakBytes: memory.rssPeakBytes,
    burstStartPercent: burst[0] ?? null,
    burstEndPercent: burst.at(-1) ?? null,
    databaseCpuPercent: cpu.length
      ? cpu.reduce((total, value) => total + value, 0) / cpu.length
      : null,
  };
}

/** 단계 안에 온전히 든 칸 가운데 값이 없는 수. 지표를 받지 않았으면 null이다. */
function missingPeriods(aws, { from, to }) {
  if (!aws?.series.length) return null;
  return aws.series.reduce((missing, { period, points }) => {
    const step = period * 1_000;
    const seen = new Set(points.map(({ at }) => Math.floor(Date.parse(at) / step)));
    let count = 0;
    for (
      let slot = Math.ceil(Date.parse(from) / step);
      (slot + 1) * step <= Date.parse(to);
      slot += 1
    )
      count += Number(!seen.has(slot));
    return missing + count;
  }, 0);
}

function judgeStage({ record, measured }, aws, compared) {
  const burst = burstPoints(aws, record);
  const invalid = [
    ...invalidReasons({
      ...measured.validity,
      completed: record.completed,
      imagesMatch: record.imagesMatch,
      rehearsal: record.rehearsal,
      missingAwsPeriods: missingPeriods(aws, record),
      burstEmptied: burst.length ? burst.some((value) => value <= 0) : null,
    }),
    // API를 바꾸는 단계는 연결이 끊기는 것을 재므로 회원의 연결 수로 가르지 않는다.
    ...(measured.realtime && !STAGES[record.stage].rollout
      ? lightMixReasons(measured.realtime)
      : []),
  ];
  const { share, ...shareRange } = databaseWaitShare(measured.share);
  const window = { from: record.from, to: record.to };
  const cloud = (metric) => ({ points: pointsOf(aws, 'database', metric) ?? [], ...window });
  const judges = {
    cpu: () => judgeCpu(cloud('CPUUtilization')),
    credit: () => judgeCredit(cloud('CPUCreditUsage')),
    connections: () => judgeConnections({ samples: measured.connections }),
    writes: () => judgeWriteLatency({ operations: measured.writes, share }),
    conflicts: () => judgeConflicts(measured.conflicts),
    instance: () => judgeInstance({ minutes: measured.minutes, share, compared }),
  };
  const verdicts = Object.fromEntries(
    (STAGES[record.stage].judged ?? []).map((name) => [
      name,
      invalid.length ? { verdict: '못 잼', value: null, note: '무효인 단계' } : judges[name](),
    ]),
  );
  return {
    id: record.id,
    stage: record.stage,
    invalid,
    verdicts,
    // AWS 지표를 받기 전에도 비교 구간을 돌릴지 알 수 있게 무효와 따로 본다.
    needsComparison:
      Boolean(STAGES[record.stage].judged?.includes('instance')) &&
      judges.instance().needsComparison,
    databaseShare: { share, ...shareRange },
    resources: resourcesOf(aws, record, measured),
    measured,
  };
}

const refusedRatio = ({ count, outcomes }) =>
  ((outcomes.refused ?? 0) + (outcomes.error ?? 0) + (outcomes.timeout ?? 0)) / count;
const overThreshold = (summary) =>
  refusedRatio(summary) >= 0.01 || summary.p95Ms > 1_500 || summary.p99Ms > 3_000;
const shown = (summary) =>
  `p95 ${Math.round(summary.p95Ms)} ms, p99 ${Math.round(summary.p99Ms)} ms, 거절 ${(refusedRatio(summary) * 100).toFixed(2)}%`;
const mib = (value) => `${(value / MIB).toFixed(1)} MiB`;

/** 유효한 단계마다 값을 하나씩 본다. 필요한 값이 하나도 없으면 ask가 null('못 잼')이다. */
function findings(stages) {
  const runs = (name) => stages.filter(({ stage, invalid }) => stage === name && !invalid.length);
  const first = (name, operation) => runs(name)[0]?.measured.operations[operation];
  const finding = (id, name, checks) => {
    const present = checks.filter((check) => check !== null);
    const known = present.filter(({ ask }) => ask !== null);
    return {
      id,
      name,
      // 하나라도 걸리면 묻는다. 걸린 것이 없어도 재지 못한 값이 있으면 묻지 않는다고 말하지 않는다.
      ask:
        known.some(({ ask }) => ask) ||
        (known.length && known.length === checks.length ? false : null),
      value: present.map(({ value }) => value).join('; '),
    };
  };
  const each = (name, check) => (runs(name).length ? runs(name).map(check) : [null]);
  const ratio = (label, before, after, over) =>
    before && after
      ? {
          ask: over(after.p95Ms / before.p95Ms),
          value: `${label} ${ms(before.p95Ms)} → ${ms(after.p95Ms)}`,
        }
      : null;
  const twice = (value) => value >= 2;
  const limits = (name) =>
    each(
      name,
      ({ id, measured: { operations } }) =>
        (operation) =>
          operations[operation]
            ? {
                ask: overThreshold(operations[operation]),
                value: `${id} ${operation}: ${shown(operations[operation])}`,
              }
            : null,
    );
  const operationsOver = (name, operations) =>
    limits(name).flatMap((check) => (check ? operations.map(check) : [null]));
  const guessing = (name) =>
    each(name, ({ id, measured: { phases } }) =>
      ratio(`${id} 정상 로그인 p95`, phases.baseline?.login, phases.attack?.login, twice),
    );

  const busy = first('journey-237', 'public-api');
  const memory = ({ id, record: { heapLimitBytes }, measured: { memory: used } }) =>
    used.rssPeakBytes === null || used.heapPeakBytes === null || !(heapLimitBytes > 0)
      ? null
      : {
          ask:
            used.rssPeakBytes >= API_MEMORY_BYTES * 0.85 ||
            heapLimitBytes + HASH_NATIVE_BYTES > API_MEMORY_BYTES,
          value: `${id} RSS ${mib(used.rssPeakBytes)}, heap ${mib(used.heapPeakBytes)}, heap 한도 ${mib(heapLimitBytes)}`,
        };
  const restarted = each('restart', ({ measured: { operations } }) => {
    const passed = operations['restart-login']?.outcomes.ok ?? 0;
    return { ask: passed > LOGIN_LIMIT_TWICE, value: `재시작 앞뒤로 통과한 로그인 ${passed}번` };
  });
  const heapBefore = runs('heap-baseline')[0]?.measured.memory.heapLastMinuteBytes ?? null;
  const heapAfter = runs('settle')[0]?.measured.memory.heapLastMinuteBytes ?? null;
  const heapLeft =
    heapBefore === null || heapAfter === null
      ? null
      : {
          ask: heapAfter - heapBefore > HEAP_LEFT_BYTES,
          value: `창이 지난 뒤 heap ${mib(heapBefore)} → ${mib(heapAfter)}`,
        };
  return [
    finding('D-LT3', '한 주소를 함께 쓰는 로그인', [
      ...each('shared-address-20', sharedAddress),
      ...each('shared-address-40', sharedAddress),
    ]),
    finding('D-LT6 1', '로그인 몰림(237명)', operationsOver('journey-237', ['login'])),
    finding('D-LT6 2', '여러 주소의 비밀번호 대입', guessing('attack')),
    finding('D-LT6 3', '없는 email', guessing('unknown-email')),
    finding('D-LT6 4', '가입·재설정·변경 몰림', [
      ...operationsOver('burst', ['signup', 'reset-password', 'change-password']),
      ...(runs('h6').length ? operationsOver('h6', ['signup', 'login']) : []),
    ]),
    finding('D-LT6 5', 'memory', [
      ...each('journey-237', memory),
      ...(runs('journey-100-long').length ? each('journey-100-long', memory) : []),
    ]),
    finding('D-LT6 6', 'libuv 경합', [
      ratio('인증 밖 읽기 p95 쉬는 때', first('idle', 'public-api'), busy, twice),
      ratio('thread 4 → 8', busy, first('threadpool-8', 'public-api'), (value) => value <= 0.8),
    ]),
    finding('D-LT6 7', '같은 host의 Web', [
      ratio(
        '로그인 화면 p95 25명',
        first('journey-25', 'login-page'),
        first('journey-237', 'login-page'),
        twice,
      ),
    ]),
    finding('D-LT6 throttle', '한도 저장소', [...restarted, heapLeft]),
    finding('D-LT7', '주소 단위 제한(#1296)', each('addresses', addressLimits).flat()),
    finding('D-LT11', '공개 화면 읽기', publicReads(runs('journey-50')[0], runs('public-read')[0])),
  ];
}

/** 한 번이라도 막힌 사용자의 비율과 로그인까지 기다린 시간. */
function sharedAddress({ id, measured: { events, host } }) {
  const outcomes = events['shared-signed-in'];
  if (!outcomes) return null;
  const { ok = 0, blocked = 0, error = 0 } = outcomes;
  const [stopped, users] = [blocked + error, ok + blocked + error];
  const wait = (value) => (value === null ? '모름' : ms(value));
  return {
    ask: stopped > 0,
    value: `${id} 막힌 사용자 ${stopped}/${users}명(${((stopped / users) * 100).toFixed(1)}%), 로그인까지 p95 ${wait(host.loginWaitP95Ms)}·최대 ${wait(host.loginWaitMaxMs)}, 끝내 로그인하지 못 한 사용자 ${error}명`,
  };
}

const LIMIT_TESTERS = 3;
const EXPECTED_AT_LIMIT = {
  'limit-short': 'ok',
  'limit-short-last': 'limited',
  'limit-long': 'ok',
  'limit-long-last': 'limited',
  'limit-forged': 'limited',
  'limit-witness': 'ok',
};
const RETRY_AFTER = ['limit-short-last', 'limit-long-last', 'limit-forged'].map(
  (operation) => `${operation}-retry-after`,
);

/** 막혀야 할 요청이 기다릴 시간과 함께 막혔고, 막히지 않아야 할 요청이 통과했고, 그동안 정상 섞음이 돌았는지. */
function addressLimits({ record, measured: { seconds, operations, events, host } }) {
  const only = (name, outcomes, wanted) =>
    outcomes && {
      ask: Object.keys(outcomes).some((outcome) => outcome !== wanted),
      value: `${name} ${countsText(outcomes)}`,
    };
  const { loginsLimited: answered, loginsThrottled: counted } = host;
  // 섞음 한 반복은 1분보다 짧지 않고 메일을 기다리면 길어진다. 절반도 돌지 않았으면 정상 부하 위에서 잰 것이 아니다.
  const users = record.users - LIMIT_TESTERS;
  const journeys = operations.renew?.count ?? 0;
  const busy = journeys >= (users * seconds) / 60 / 2;
  return [
    ...Object.entries(EXPECTED_AT_LIMIT).map(
      ([name, wanted]) => only(name, operations[name]?.outcomes, wanted) ?? null,
    ),
    ...RETRY_AFTER.map((name) => only(name, events[name], 'ok') ?? null),
    counted === null
      ? null
      : { ask: counted !== answered, value: `API가 센 제한 ${counted}번, 응답 429 ${answered}번` },
    { ask: busy ? false : null, value: `정상 섞음 ${journeys}번(${users}명)` },
  ];
}

function publicReads(baseline, reading) {
  if (!baseline || !reading) return [null];
  return reading.measured.steps.flatMap((step, index) =>
    AUTHENTICATED.flatMap((operation) => {
      const [before, after] = [baseline.measured.operations[operation], step[operation]];
      if (!before || !after) return [null];
      const added = after.p95Ms - before.p95Ms;
      return {
        ask: added > 50 && added > before.p95Ms * 0.1,
        value: `초당 ${PUBLIC_READ_STEPS[index]} ${operation} ${ms(before.p95Ms)} → ${ms(after.p95Ms)}`,
      };
    }),
  );
}

export function buildReport(input, aws) {
  for (const { record } of input)
    if (!Object.hasOwn(STAGES, record.stage)) throw new Error(`unknown stage: ${record.stage}`);
  // 비교 구간은 판정 단계보다 뒤에 돌므로 먼저 판정해 유효한 것만 쓴다.
  const comparison = input
    .filter(({ record }) => record.stage === 'compare-237')
    .find((stage) => !judgeStage(stage, aws, null).invalid.length);
  const stages = input.map((stage) => ({
    ...judgeStage(stage, aws, comparison?.measured.minutes ?? null),
    record: stage.record,
  }));
  const criteria = Object.fromEntries(
    Object.keys(CRITERIA).map((name) => [
      name,
      decideRepeats(
        stages.flatMap(({ verdicts }) => (verdicts[name] ? [verdicts[name].verdict] : [])),
      ),
    ]),
  );
  return { stages, criteria, findings: findings(stages) };
}

const point = (value) => orUnknown(value, (known) => `${known.toFixed(1)}%`);

/** 기준마다 판정에 쓴 값. */
const SHOWN_VALUES = {
  cpu: point,
  credit: (value) => `순 소비 ${value.toFixed(1)}개`,
  connections: (value) => `넘은 표본 ${percent(value)}`,
  writes: (value) =>
    value.map((entry) => `${entry.operation} ${orUnknown(entry.ms, ms)}`).join(', '),
  conflicts: (value) => `${(value * 100).toFixed(3)}%`,
  instance: (value) =>
    `1분 p95 최대 ${ms(Math.max(...value.map(({ p95Ms }) => p95Ms ?? 0)))}, 실패 ${value.reduce((total, { failed }) => total + failed, 0)}건`,
};
const shownValue = (name, value) => (value === null ? '' : `(${SHOWN_VALUES[name](value)})`);

export function renderReport({ stages, criteria, findings: found }) {
  const asked = { true: '묻는다', false: '묻지 않는다', null: '못 잼' };
  return [
    '## 기준',
    table(
      ['기준', '판정', '더 돌려야 함', '단계마다의 판정'],
      Object.entries(CRITERIA).map(([name, label]) => [
        label,
        criteria[name].verdict,
        criteria[name].needsAnother ? '예' : '아니요',
        stages
          .filter(({ verdicts }) => verdicts[name])
          .map(({ id, verdicts }) =>
            [
              id,
              verdicts[name].verdict,
              shownValue(name, verdicts[name].value),
              verdicts[name].note,
            ]
              .filter(Boolean)
              .join(' '),
          )
          .join('; '),
      ]),
    ),
    '## Owner에게 묻는 조건',
    table(
      ['항목', '이름', '답', '값'],
      found.map(({ id, name, ask, value }) => [id, name, asked[ask], value]),
    ),
    '## 단계',
    table(
      ['단계', '무효 이유', 'DB 대기 몫', '비교 구간 필요'],
      stages.map(({ id, invalid, databaseShare: { low, high, share }, needsComparison }) => [
        id,
        invalid.join('; ') || '없음',
        `${share}(${percent(low)}~${percent(high)})`,
        needsComparison ? '예' : '아니요',
      ]),
    ),
    ...realtimeSections(stages),
    '## 자원',
    table(
      [
        ...['단계', 'host CPU 최대', 'host burst 앞뒤', 'API CPU 평균', 'RDS CPU 평균'],
        ...[
          'event loop 지연 최대',
          'API RSS 최대',
          '한 주소의 로그인 최대(60초·600초)',
          '한도 key(계산)',
        ],
      ],
      stages.map(({ id, resources: used }) => [
        id,
        point(used.cpuPeakPercent),
        `${point(used.burstStartPercent)} → ${point(used.burstEndPercent)}`,
        point(used.apiCpuPercent),
        point(used.databaseCpuPercent),
        orUnknown(used.eventLoopLagPeakSeconds, (value) => ms(value * 1_000)),
        orUnknown(used.rssPeakBytes, mib),
        `${used.loginsPerMinutePeak}번·${used.loginsPerTenMinutesPeak}번`,
        used.throttleKeys,
      ]),
    ),
    '## 작업',
    table(
      ['단계', '작업', '수', '평균', 'p95', 'p99', '결과'],
      stages.flatMap(({ id, measured }) =>
        Object.entries(measured.operations).map(([operation, summary]) => [
          id,
          operation,
          summary.count,
          ms(summary.averageMs),
          ms(summary.p95Ms),
          ms(summary.p99Ms),
          countsText(summary.outcomes),
        ]),
      ),
    ),
    '## 요청이 아닌 사건',
    table(
      ['단계', '사건', '결과'],
      stages.flatMap(({ id, measured }) =>
        Object.entries(measured.events).map(([name, outcomes]) => [id, name, countsText(outcomes)]),
      ),
    ),
    '',
  ].join('\n\n');
}

/** 단계 하나의 원출력을 판정에 쓰는 값으로. 회원이 있으면 실시간 값도 낸다. */
export function measureRun({ record, k6, samples, statements, notifications }, idle) {
  const window = { from: Date.parse(record.from), to: Date.parse(record.to) };
  const stage = STAGES[record.stage];
  const realtime = record.members
    ? measureRealtime({
        ...{ window, k6, samples, statements, notifications },
        members: record.members,
        pace: record.pace ?? paceOf(stage),
        startedAt: Date.parse(record.startedAt),
        rollout: record.rollout,
      })
    : null;
  return {
    ...measureStage({
      ...{ window, k6, samples, statements },
      idleBusyAverage: idle,
      steps: record.stage === 'public-read' ? PUBLIC_READ_STEPS.length : 0,
      realtimeSeconds: realtime ? realtime.heldSeconds : 0,
      memberLimitsExpected: stage.profile === 'reconnect',
      members: record.members ?? 0,
    }),
    realtime,
  };
}

async function readResults(directory) {
  const stages = [];
  let idle = null;
  for (const name of readdirSync(directory).sort()) {
    // 시작하지 않은 단계에는 원출력이 없다.
    if (!existsSync(join(directory, name, 'k6.csv.gz'))) continue;
    const run = await readStage(join(directory, name));
    const { record, samples } = run;
    if (record.stage === 'idle')
      idle = idleBusyAverage(samples, {
        from: Date.parse(record.from),
        to: Date.parse(record.to),
      });
    stages.push({ record, measured: measureRun(run, idle) });
  }
  return stages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({
    options: { results: { type: 'string' }, aws: { type: 'string' }, out: { type: 'string' } },
  });
  const aws = values.aws ? JSON.parse(readFileSync(values.aws, 'utf8')) : null;
  const report = buildReport(await readResults(values.results), aws);
  writeFileSync(join(values.out, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
  writeFileSync(join(values.out, 'report.md'), renderReport(report));
  process.stdout.write(
    `REPORT stages=${report.stages.length} invalid=${report.stages.filter(({ invalid }) => invalid.length).length}\n`,
  );
}
