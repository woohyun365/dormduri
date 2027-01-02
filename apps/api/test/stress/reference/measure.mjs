// 한 단계의 원출력(k6 CSV, 5초 표본, query 통계)을 판정기(judge.mjs)가 받는 값으로 바꾼다. 읽지 못한 값은 0이 아니라 null로 낸다.
// 부하 host에서도 도는 파일이라 Node 기본 module만 쓴다.
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';

const POOL_BUSY = 5;
const SAMPLE_MS = 5_000;
const MAX_GAP_MS = 60_000;
const MINUTE_MS = 60_000;
const DISPATCH_ROUND_TRIP_SECONDS = 0.002;
const SOURCES = ['database', 'reference', 'load'];
/** 제한에 걸리는 것이 목적인 요청. 그 밖의 429는 단계를 무효로 만든다. */
const EXPECTED_LIMITS = /^(limit-|guess$|abuse-|shared-|restart-)/u;
/** 비밀번호 hash를 부르지 않는 인증 요청(기준 5). */
const WITHOUT_HASH = new Set(['send-code', 'check-code', 'renew', 'sessions']);
/** 한 주소의 로그인 한도를 쓰는 요청. 한 주소 시나리오의 로그인 화면(shared-page)은 화면이라 뺀다. */
const LOGIN_ATTEMPTS =
  /^(login|login-wrong|login-lock|prepare-login|guess|(limit|abuse|shared|restart)-(?!page$).*)$/u;
/** 회원의 요청. 한 주소가 한꺼번에 다시 붙는 단계에서는 이 요청이 한도에 걸리는 것을 잰다. */
const MEMBER_REQUESTS = /^member-/u;
/** session을 실어야 답하는 API 경로. 전역 한도가 주소가 아니라 계정으로 센다. ticket 발급은 자기 주소 한도를 따로 더 둔다. */
const WITH_SESSION =
  /^\/api\/(auth\/(sessions|change-password)|notifications|users|support|realtime\/tickets)(\/|$)/u;
/** API가 session 없는 요청 하나를 세는 한도 key의 수. 로그인은 공통·60초·600초 셋이다. 화면과 법적 문서에는 한도가 없다. */
const throttlersOf = (path = '') =>
  path === '/api/auth/login' ? 3 : Number(/^\/api\/(?!legal\/)/u.test(path));
/** 요청 기록에서 방문 신호의 이름. */
const ENTRY_SIGNAL = 'entry-signal';
/** 기준 3의 쓰기 작업과 그 API route, 같은 route로 가는 k6 작업. */
const LOGIN = {
  route: '/auth/login',
  operations: /^(login|login-wrong|login-lock|prepare-login)$/u,
};
const WRITES = [
  {
    operation: 'send-code',
    route: '/auth/send-signup-code',
    operations: /^(prepare-)?send-code$/u,
  },
  { operation: 'login', ...LOGIN },
  { operation: 'login-wrong', ...LOGIN },
  { operation: 'login-lock', ...LOGIN },
  { operation: 'renew', route: '/auth/renew-session', operations: /^(member-)?renew$/u },
];

const sum = (values) => values.reduce((total, value) => total + value, 0);
const average = (values) => (values.length ? sum(values) / values.length : null);
const peak = (values) =>
  values.length ? values.reduce((left, right) => Math.max(left, right)) : null;

/** 가장 가까운 순위의 값. */
export function percentile(values, ratio) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * ratio) - 1] ?? null;
}

/** 줄마다 tag를 읽는 metric. timed는 값이 시간(ms)인 것이다. */
const TAGGED = {
  operation_ms: { list: 'requests', timed: true },
  outcome: { list: 'events' },
  arrival_ms: { list: 'arrivals', timed: true },
  connection: { list: 'connections' },
};

/** k6 CSV에서 이 시험이 낸 줄만 읽는다. 값에 쉼표가 없는 metric만 고르므로 쉼표로 나눈다. */
export async function parseK6Lines(lines) {
  const output = {
    ...{ requests: [], events: [], codeWaits: [], loginWaits: [], dropped: 0 },
    ...{ arrivals: [], connections: [] },
  };
  let columns = null;
  for await (const line of lines) {
    const cells = line.split(',');
    if (!columns) {
      columns = Object.fromEntries(cells.map((name, index) => [name, index]));
      if (!('metric_value' in columns && 'timestamp' in columns && 'extra_tags' in columns))
        throw new Error('the k6 CSV header is not the expected one');
      continue;
    }
    const value = Number(cells[columns.metric_value]);
    if (cells[0] === 'dropped_iterations') output.dropped += value;
    else if (cells[0] === 'code_wait_ms') output.codeWaits.push(value);
    else if (cells[0] === 'login_wait_ms') output.loginWaits.push(value);
    else if (Object.hasOwn(TAGGED, cells[0])) {
      const tags = Object.fromEntries(
        cells[columns.extra_tags].split('&').map((tag) => tag.split('=')),
      );
      const at = Number(cells[columns.timestamp]);
      const { list, timed } = TAGGED[cells[0]];
      output[list].push(timed ? { at, ms: value, ...tags } : { at, ...tags });
    }
  }
  return output;
}

export const labelsOf = (text) =>
  Object.fromEntries(
    [...text.matchAll(/(\w+)="([^"]*)"/gu)].map(([, name, value]) => [name, value]),
  );

/** 표본 하나에 있는 그 이름의 series. */
export const seriesNames = (api, name) =>
  Object.keys(api).filter((key) => key === name || key.startsWith(`${name}{`));

/** 표본 하나에서 이름과 label로 고른 series 값의 합. */
export const seriesSum = (api, name, keep = () => true) =>
  sum(
    seriesNames(api, name)
      .filter((key) => keep(labelsOf(key.slice(name.length))))
      .map((key) => api[key]),
  );

/** 표본에 그 이름이 있을 때의 값. 없으면 0이 아니라 null이다. */
export const seriesValue = (api, name) =>
  seriesNames(api, name).length ? seriesSum(api, name) : null;

const withApi = (samples) =>
  samples.filter((sample) => sample.source === 'reference' && Object.keys(sample.api ?? {}).length);

/**
 * counter가 첫 표본과 끝 표본 사이에 는 양. 아직 한 번도 세지 않은 series는 없으므로 0으로 보되, API가 그 이름 자체를 내지
 * 않았거나 중간에 다시 시작했으면 null이다.
 */
export function increase(samples, name, keep = () => true) {
  const api = withApi(samples).map((sample) => sample.api);
  if (api.length < 2 || !(`# TYPE ${name.replace(/_(sum|count|bucket)$/u, '')}` in api.at(-1)))
    return null;
  const started = api.map((values) => seriesSum(values, 'process_cpu_seconds_total'));
  if (started.some((value, index) => index && value < started[index - 1])) return null;
  return seriesSum(api.at(-1), name, keep) - seriesSum(api[0], name, keep);
}

/** 1분 넘게 떨어진 두 표본으로 낸 CPU 이용률의 최댓값(%). */
export function cpuPercentPeak(samples) {
  const values = [];
  let end = 0;
  for (const { at, cpu } of samples) {
    while (end < samples.length && Date.parse(samples[end].at) - Date.parse(at) < MINUTE_MS)
      end += 1;
    if (end === samples.length) break;
    const later = samples[end].cpu;
    values.push(100 * (1 - (later.idle - cpu.idle) / (later.total - cpu.total)));
  }
  return peak(values);
}

/** 앞뒤 query 통계의 차이. 같은 query라도 role마다 따로 센다. heldSeconds는 호출마다 왕복을 더해 연결을 쥔 시간으로 본 값이다. */
export function statementCost(before, after, keep) {
  const key = ({ role, queryid }) => `${role}/${queryid}`;
  const earlier = new Map(before.map((entry) => [key(entry), entry]));
  const added = after.filter(keep).map((entry) => {
    const { calls = 0, totalMs = 0 } = earlier.get(key(entry)) ?? {};
    return { calls: entry.calls - calls, totalMs: entry.totalMs - totalMs };
  });
  const calls = sum(added.map((entry) => entry.calls));
  const totalMs = sum(added.map((entry) => entry.totalMs));
  return { calls, totalMs, heldSeconds: totalMs / 1_000 + calls * DISPATCH_ROUND_TRIP_SECONDS };
}

/** 메일 발송기가 DB 연결을 쥔 시간. 대기열에 넣는 INSERT는 요청이 한 것이라 뺀다. */
export function dispatcherSeconds(before, after) {
  const isDispatcher = ({ query }) =>
    query.includes('"AuthMailOutboxEvent"') && !/^\s*INSERT/iu.test(query);
  return after.some(isDispatcher) ? statementCost(before, after, isDispatcher).heldSeconds : null;
}

/** 운영에 없는 연결: 표본을 읽는 role과 알림을 만드는 명령(migration role). 그 명령은 백오피스 몫 7에 이미 든 일을 대신한다. */
const NOT_IN_PRODUCTION = /^dormduri_(load_sampler|migrator)\//u;

function connectionsOf(samples) {
  return samples
    .filter(({ source, error }) => source === 'database' && !error)
    .map(({ at, connections }) => {
      const roles = Object.entries(connections);
      return {
        at: Date.parse(at),
        busy: sum(
          roles
            .filter(([key]) => /^dormduri_api\/(active|idle in transaction)/u.test(key))
            .map(([, count]) => count),
        ),
        total: sum(roles.filter(([key]) => !NOT_IN_PRODUCTION.test(key)).map(([, count]) => count)),
      };
    });
}

/**
 * 그 시각에 가장 가까운 DB 표본이 연결 대부분에서 query를 실행하고 있었는지. 앞뒤의 다른 표본까지 넓히면 DB가 잠깐 바빴던 때의 곁에 쌓인
 * 대기도 DB 몫이 된다. 읽지 못한 표본이 가장 가까우면 모르는 것이라 세지 않는다. API가 쥔 채 쉬는 연결(idle in transaction)은 API가 CPU를
 * 받지 못할 때도 늘어 뺀다.
 */
function databaseFullAt(samples) {
  const seen = samples
    .filter(({ source }) => source === 'database')
    .map(({ at, error, connections }) => ({
      at: Date.parse(at),
      full:
        !error &&
        sum(
          Object.entries(connections)
            .filter(([key]) => /^dormduri_api\/active/u.test(key))
            .map(([, count]) => count),
        ) >= POOL_BUSY,
    }));
  return (time) => {
    let nearest = null;
    for (const sample of seen)
      if (!nearest || Math.abs(sample.at - time) < Math.abs(nearest.at - time)) nearest = sample;
    return nearest !== null && nearest.full && Math.abs(nearest.at - time) <= SAMPLE_MS;
  };
}

const inside =
  ({ from, to }) =>
  (sample) => {
    const at = Date.parse(sample.at);
    return at >= from && at <= to;
  };

export const idleBusyAverage = (samples, window) =>
  average(connectionsOf(samples.filter(inside(window))).map(({ busy }) => busy));

const failed = ({ outcome }) => outcome === 'error' || outcome === 'timeout';

function summarize(requests) {
  const groups = {};
  for (const request of requests) (groups[request.operation] ??= []).push(request);
  return Object.fromEntries(
    Object.entries(groups).map(([operation, group]) => {
      const times = group.map(({ ms }) => ms);
      const outcomes = {};
      for (const { outcome } of group) outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      return [
        operation,
        {
          count: group.length,
          averageMs: average(times),
          p95Ms: percentile(times, 0.95),
          p99Ms: percentile(times, 0.99),
          outcomes,
        },
      ];
    }),
  );
}

function minuteValues(requests, { from, to }) {
  const minutes = Array.from({ length: Math.floor((to - from) / MINUTE_MS) }, () => []);
  for (const request of requests)
    minutes[Math.floor((request.at - from) / MINUTE_MS)]?.push(request);
  return minutes.map((group) => ({
    count: group.length,
    failed: group.filter(failed).length,
    p95Ms: percentile(
      group.map(({ ms }) => ms),
      0.95,
    ),
  }));
}

function databaseShare({ window, requests, samples, connections, statements, idle, realtime }) {
  const crowded = connections.filter(({ busy }) => busy >= POOL_BUSY).map(({ at }) => at);
  const databaseFull = databaseFullAt(samples);
  let index = 0;
  const crowdedMs = [...requests]
    .sort((left, right) => left.at - right.at)
    .filter(({ at }) => {
      while (index < crowded.length && crowded[index] < at - SAMPLE_MS) index += 1;
      return index < crowded.length && crowded[index] <= at + SAMPLE_MS;
    })
    .map(({ ms }) => ms);
  const pool = withApi(samples).map(({ at, api }) => ({
    at: Date.parse(at),
    total: seriesSum(api, 'api_prisma_pool_connections', ({ state }) => state === 'total'),
    waiting: seriesSum(api, 'api_prisma_pool_connections', ({ state }) => state === 'waiting'),
  }));
  // 이 gauge가 갱신되지 않는 판은 연결이 있어도 total이 0이다. 그때는 대기 수를 읽지 못한 것이다.
  const live = pool.some(({ total }) => total > 0);
  const loginHash = increase(samples, 'api_auth_login_password_verify_duration_seconds_sum');
  const otherHash = increase(
    samples,
    'api_auth_password_hash_duration_seconds_sum',
    ({ operation }) => !operation.startsWith('login_'),
  );
  return {
    seconds: (window.to - window.from) / 1_000,
    busyAverage: average(connections.map(({ busy }) => busy)),
    waitingAverage: live ? average(pool.map(({ waiting }) => waiting)) : null,
    // 그 가운데 같은 때 DB가 연결 대부분의 query를 실행하고 있던 몫.
    databaseWaitingAverage: live
      ? average(pool.map(({ at, waiting }) => (databaseFull(at) ? waiting : 0)))
      : null,
    idleBusyAverage: idle,
    apiRequestSeconds: increase(
      samples,
      'api_http_request_duration_seconds_sum',
      ({ route }) => !/^\/(internal|health)\b/u.test(route),
    ),
    hashSeconds: loginHash === null || otherHash === null ? null : loginHash + otherHash,
    codeRequests: increase(
      samples,
      'api_http_requests_total',
      ({ route, status_class: status }) =>
        /^\/auth\/send-.*-code$/u.test(route) && status === '2xx',
    ),
    otherHashQueued: increase(
      samples,
      'api_auth_password_hash_admission_total',
      ({ operation, outcome }) => outcome === 'queued' && !operation.startsWith('login_'),
    ),
    dispatcherSeconds: dispatcherSeconds(statements.before, statements.after),
    realtimeSeconds: realtime,
    crowdedRequestSeconds: connections.length ? sum(crowdedMs) / 1_000 : null,
  };
}

const ratioMs = (seconds, count) => (seconds === null || !count ? null : (seconds / count) * 1_000);

/** API histogram으로 본 p95가 드는 칸의 위 끝(초). k6 값에서 계산한 p95와 견주는 데만 쓴다. */
function bucketP95(samples, route) {
  const name = 'api_http_request_duration_seconds_bucket';
  const bounds = new Set(
    seriesNames(withApi(samples).at(-1)?.api ?? {}, name).map((key) => labelsOf(key).le),
  );
  const at = (le) =>
    increase(samples, name, (labels) => labels.route === route && labels.le === le) ?? 0;
  const total = at('+Inf');
  if (!total) return null;
  const finite = [...bounds].map(Number).filter(Number.isFinite);
  finite.sort((left, right) => left - right);
  return finite.find((bound) => at(String(bound)) >= total * 0.95) ?? Infinity;
}

function writeOperations(requests, operations, samples) {
  const hashMs = ratioMs(
    increase(samples, 'api_auth_login_password_verify_duration_seconds_sum'),
    increase(samples, 'api_auth_login_password_verify_duration_seconds_count'),
  );
  return WRITES.map(({ operation, route, operations: sameRoute }) => {
    const onRoute = ({ route: actual }) => actual === route;
    return {
      operation,
      count: operations[operation]?.count ?? 0,
      p95Ms: operations[operation]?.p95Ms ?? null,
      routeAverageMs: average(
        requests.filter((entry) => sameRoute.test(entry.operation)).map(({ ms }) => ms),
      ),
      apiAverageMs: ratioMs(
        increase(samples, 'api_http_request_duration_seconds_sum', onRoute),
        increase(samples, 'api_http_request_duration_seconds_count', onRoute),
      ),
      hashAverageMs: route === LOGIN.route ? hashMs : 0,
      apiP95BucketSeconds: bucketP95(samples, route),
    };
  });
}

function conflicts(samples) {
  const deadlocks = samples
    .filter(({ source, error }) => source === 'database' && !error)
    .map(({ database }) => database.deadlocks);
  const retried = (outcome) =>
    increase(
      samples,
      'api_prisma_transaction_retries_total',
      (labels) => labels.outcome === outcome,
    );
  return {
    retries: retried('retry'),
    exhausted: retried('exhausted'),
    deadlocks: deadlocks.length < 2 ? null : deadlocks.at(-1) - deadlocks[0],
    renewalConflicts: increase(
      samples,
      'api_auth_session_renewals_total',
      ({ outcome }) => outcome === 'stale' || outcome === 'reused',
    ),
    writes: increase(
      samples,
      'api_http_requests_total',
      ({ method, route }) =>
        method !== 'GET' &&
        route.startsWith('/auth/') &&
        !/\/(validate-nickname|journey)/u.test(route),
    ),
  };
}

/** 표본이 1분 넘게 빈 곳의 수. 구간의 앞뒤도 센다. */
function gaps(samples, { from, to }) {
  return SOURCES.map((source) => {
    const times = (source === 'reference' ? withApi(samples) : samples)
      .filter((sample) => sample.source === source && !sample.error)
      .map(({ at }) => Date.parse(at));
    return [from, ...times].filter((at, index, all) => (all[index + 1] ?? to) - at > MAX_GAP_MS)
      .length;
  }).reduce((total, count) => total + count, 0);
}

/** 시간을 고르게 나눈 구간마다의 작업 값. 공개 화면 읽기를 단계로 올리는 동안의 인증 요청을 나누는 데 쓴다. */
function bySteps(requests, { from, to }, count) {
  const length = (to - from) / count;
  return Array.from({ length: count }, (_, index) =>
    summarize(requests.filter(({ at }) => Math.floor((at - from) / length) === index)),
  );
}

const byPhase = (requests) =>
  Object.fromEntries(
    [...new Set(requests.map(({ phase }) => phase))]
      .filter(Boolean)
      .map((phase) => [phase, summarize(requests.filter((request) => request.phase === phase))]),
  );

/** 한 주소가 이 길이의 창 하나에 보낸 가장 많은 로그인. */
function loginsPeak(requests, windowMs) {
  const bySlot = {};
  for (const { slot, at, operation } of requests)
    if (LOGIN_ATTEMPTS.test(operation)) (bySlot[slot] ??= []).push(at);
  let most = 0;
  for (const times of Object.values(bySlot)) {
    times.sort((left, right) => left - right);
    let start = 0;
    for (const [end, at] of times.entries()) {
      while (at - times[start] >= windowMs) start += 1;
      most = Math.max(most, end - start + 1);
    }
  }
  return most;
}

/**
 * 부하가 만든 한도 key의 수. session 없는 요청은 주소와 경로의 짝마다, session을 실은 요청은 계정과 경로의 짝마다 생긴다. 기록에는
 * 계정이 없어, 회원은 저마다 같은 경로를 모두 읽는다고 보고 나머지는 요청마다 다른 계정으로 센다. session을 실은 주소마다 상한 key가,
 * 비밀번호 변경마다 시도 제한 key가 하나 더 생긴다.
 */
function throttleKeys(requests, members) {
  const signedIn = requests.filter(({ path = '' }) => WITH_SESSION.test(path));
  const pairs = new Map(
    requests
      .filter(({ path = '' }) => !WITH_SESSION.test(path))
      .map(({ slot, path }) => [`${slot} ${path}`, throttlersOf(path)]),
  );
  const ofMembers = signedIn.filter(({ operation }) => MEMBER_REQUESTS.test(operation));
  const changes = signedIn.filter(({ path }) => path === '/api/auth/change-password');
  return (
    sum([...pairs.values()]) +
    new Set(ofMembers.map(({ path }) => path)).size * members +
    (signedIn.length - ofMembers.length) +
    new Set(signedIn.map(({ slot }) => slot)).size +
    changes.length
  );
}

function countEvents(events) {
  const counted = {};
  for (const { operation, outcome } of events) {
    const outcomes = (counted[operation] ??= {});
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
  }
  return counted;
}

const least = (values) => (values.length ? -peak(values.map((value) => -value)) : null);

/**
 * realtimeSeconds는 회원이 있는 단계에서 요청 말고 실시간 일이 DB 연결을 쥔 시간(realtime.mjs)이고, 회원이 없으면 0이다.
 * memberLimitsExpected는 회원의 요청이 한도에 걸리는 것을 재는 단계인지이고, members는 회원 수다.
 */
export function measureStage({
  window,
  k6,
  samples: all,
  statements,
  idleBusyAverage: idle,
  steps = 0,
  realtimeSeconds = 0,
  memberLimitsExpected = false,
  members = 0,
}) {
  const samples = all.filter(inside(window));
  const requests = k6.requests.filter(({ at }) => at >= window.from && at <= window.to);
  const connections = connectionsOf(samples);
  const operations = summarize(requests);
  const api = withApi(samples).map((sample) => sample.api);
  const events = countEvents(k6.events);
  const present = (value) => value !== null;
  const gauge = (name) => api.map((values) => seriesValue(values, name)).filter(present);
  const reference = samples.filter(({ source, error }) => source === 'reference' && !error);
  const heap = (from) =>
    withApi(samples)
      .filter(({ at }) => Date.parse(at) >= from)
      .map((sample) => seriesValue(sample.api, 'nodejs_heap_size_used_bytes'))
      .filter(present);
  const apiCpuSeconds = increase(samples, 'process_cpu_seconds_total');
  const ready = k6.events.filter(({ operation }) => operation === 'prepared');
  const limited = ({ outcome }) => outcome === 'limited';
  const logins = operations.login;
  return {
    seconds: (window.to - window.from) / 1_000,
    operations,
    events,
    phases: byPhase(requests),
    steps: bySteps(requests, window, steps),
    minutes: minuteValues(
      requests.filter(({ operation }) => WITHOUT_HASH.has(operation)),
      window,
    ),
    connections,
    share: databaseShare({
      ...{ window, requests, samples, connections, statements, idle },
      realtime: realtimeSeconds,
    }),
    writes: writeOperations(requests, operations, samples),
    conflicts: conflicts(samples),
    validity: {
      loadCpuMaxPercent: cpuPercentPeak(
        samples.filter(({ source, error }) => source === 'load' && !error),
      ),
      droppedIterations: k6.dropped,
      // 503 뒤의 429는 앞 요청이 저장됐다는 답이라 준비가 이어진다(k6/client.js).
      limitedJourneyRequests:
        k6.requests.filter(
          (request) =>
            limited(request) &&
            !EXPECTED_LIMITS.test(request.operation) &&
            !(memberLimitsExpected && MEMBER_REQUESTS.test(request.operation)),
        ).length - (events['stored-before-limit']?.ok ?? 0),
      sampleGaps: gaps(samples, window),
      unpreparedRatio: ready.length
        ? ready.filter(({ outcome }) => outcome !== 'ok').length / ready.length
        : 0,
      rejectedLoginRatio: logins ? (logins.outcomes.rejected ?? 0) / logins.count : 0,
      // Web이 200으로 답해 요청 기록에는 보이지 않으므로 API가 센 값으로 본다. 세다가 실패한 것은 부하의 결과라 무효로 보지 않는다.
      // 모두 로그인하면 몇 초 만에 끝나는 단계도 있어 구간 앞뒤의 표본까지 쓴다.
      entrySignalsLeftOut: operations[ENTRY_SIGNAL]
        ? increase(
            all,
            'api_entry_signal_total',
            ({ outcome }) => outcome !== 'counted' && outcome !== 'failed',
          )
        : 0,
    },
    memory: {
      rssPeakBytes: peak(gauge('process_resident_memory_bytes')),
      heapPeakBytes: peak(heap(window.from)),
      heapLastMinuteBytes: least(heap(window.to - MINUTE_MS)),
    },
    host: {
      cpuPeakPercent: cpuPercentPeak(reference),
      apiCpuPercent:
        apiCpuSeconds === null ? null : (apiCpuSeconds / (window.to - window.from)) * 100_000,
      eventLoopLagPeakSeconds: peak(gauge('nodejs_eventloop_lag_p99_seconds')),
      codeWaitP95Ms: percentile(k6.codeWaits, 0.95),
      loginWaitP95Ms: percentile(k6.loginWaits, 0.95),
      loginWaitMaxMs: peak(k6.loginWaits),
      throttleKeys: throttleKeys(requests, members),
      loginsLimited: requests.filter(
        (request) => limited(request) && LOGIN_ATTEMPTS.test(request.operation),
      ).length,
      loginsThrottled: increase(samples, 'api_auth_login_throttle_total'),
      loginsPerMinutePeak: loginsPeak(requests, MINUTE_MS),
      loginsPerTenMinutesPeak: loginsPeak(requests, 10 * MINUTE_MS),
    },
  };
}

const jsonLines = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

/** run-stage.mjs가 단계 하나의 디렉터리에 남긴 원출력. */
export async function readStage(directory) {
  const text = createReadStream(join(directory, 'k6.csv.gz')).pipe(createGunzip());
  const notifications = join(directory, 'notifications.json');
  return {
    record: JSON.parse(readFileSync(join(directory, 'stage.json'), 'utf8')),
    notifications: existsSync(notifications)
      ? JSON.parse(readFileSync(notifications, 'utf8'))
      : null,
    k6: await parseK6Lines(createInterface({ input: text, crlfDelay: Infinity })),
    samples: jsonLines(join(directory, 'samples.jsonl')),
    statements: {
      before: jsonLines(join(directory, 'statements-before.jsonl')),
      after: jsonLines(join(directory, 'statements-after.jsonl')),
    },
  };
}
