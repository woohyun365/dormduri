// 한 단계의 원출력(k6 CSV, 5초 표본, query 통계)을 판정기(judge.mjs)가 받는 값으로 바꾼다. 읽지 못한 값은 0이 아니라 null로 낸다.
// 부하 host에서도 도는 파일이라 Node 기본 module만 쓴다.
import { createReadStream, readFileSync } from 'node:fs';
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
/** 한 주소의 로그인 한도를 쓰는 요청. */
const LOGIN_ATTEMPTS =
  /^(login|login-wrong|login-lock|prepare-login|guess|(limit|abuse|shared|restart)-.*)$/u;
/** API가 요청 하나를 세는 한도 key의 수. 로그인은 공통·60초·600초 셋이다. 그 밖의 경로는 화면이거나 한도가 없다(법적 문서). */
const throttlersOf = (path = '') =>
  path === '/api/auth/login' ? 3 : Number(path.startsWith('/api/auth/'));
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
  { operation: 'renew', route: '/auth/renew-session', operations: /^renew$/u },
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

/** k6 CSV에서 이 시험이 낸 줄만 읽는다. 값에 쉼표가 없는 metric만 고르므로 쉼표로 나눈다. */
export async function parseK6Lines(lines) {
  const output = { requests: [], events: [], codeWaits: [], loginWaits: [], dropped: 0 };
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
    else if (cells[0] === 'operation_ms' || cells[0] === 'outcome') {
      const tags = Object.fromEntries(
        cells[columns.extra_tags].split('&').map((tag) => tag.split('=')),
      );
      const at = Number(cells[columns.timestamp]);
      if (cells[0] === 'operation_ms') output.requests.push({ at, ms: value, ...tags });
      else output.events.push({ at, ...tags });
    }
  }
  return output;
}

const labelsOf = (text) =>
  Object.fromEntries(
    [...text.matchAll(/(\w+)="([^"]*)"/gu)].map(([, name, value]) => [name, value]),
  );

/** 표본 하나에서 이름과 label로 고른 series 값의 합. */
export const seriesSum = (api, name, keep = () => true) =>
  sum(
    Object.entries(api)
      .filter(
        ([key]) =>
          (key === name || key.startsWith(`${name}{`)) && keep(labelsOf(key.slice(name.length))),
      )
      .map(([, value]) => value),
  );

/** 표본에 그 이름이 있을 때의 값. 없으면 0이 아니라 null이다. */
export const seriesValue = (api, name) =>
  Object.keys(api).some((key) => key === name || key.startsWith(`${name}{`))
    ? seriesSum(api, name)
    : null;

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

/** 메일 발송기가 DB 연결을 쥔 시간. 대기열에 넣는 INSERT는 요청이 한 것이라 뺀다. */
export function dispatcherSeconds(before, after) {
  const isDispatcher = ({ query }) =>
    query.includes('"AuthMailOutboxEvent"') && !/^\s*INSERT/iu.test(query);
  const found = after.filter(isDispatcher);
  if (!found.length) return null;
  const earlier = new Map(before.map((entry) => [entry.queryid, entry]));
  return sum(
    found.map(({ queryid, calls, totalMs }) => {
      const { calls: callsBefore = 0, totalMs: before_ = 0 } = earlier.get(queryid) ?? {};
      return (totalMs - before_) / 1_000 + (calls - callsBefore) * DISPATCH_ROUND_TRIP_SECONDS;
    }),
  );
}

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
        total: sum(
          roles
            .filter(([key]) => !key.startsWith('dormduri_load_sampler/'))
            .map(([, count]) => count),
        ),
      };
    });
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

function databaseShare({ window, requests, samples, connections, statements, idle }) {
  const crowded = connections.filter(({ busy }) => busy >= POOL_BUSY).map(({ at }) => at);
  let index = 0;
  const crowdedMs = [...requests]
    .sort((left, right) => left.at - right.at)
    .filter(({ at }) => {
      while (index < crowded.length && crowded[index] < at - SAMPLE_MS) index += 1;
      return index < crowded.length && crowded[index] <= at + SAMPLE_MS;
    })
    .map(({ ms }) => ms);
  const pool = withApi(samples).map(({ api }) => ({
    total: seriesSum(api, 'api_prisma_pool_connections', ({ state }) => state === 'total'),
    waiting: seriesSum(api, 'api_prisma_pool_connections', ({ state }) => state === 'waiting'),
  }));
  const loginHash = increase(samples, 'api_auth_login_password_verify_duration_seconds_sum');
  const otherHash = increase(
    samples,
    'api_auth_password_hash_duration_seconds_sum',
    ({ operation }) => !operation.startsWith('login_'),
  );
  return {
    seconds: (window.to - window.from) / 1_000,
    busyAverage: average(connections.map(({ busy }) => busy)),
    // 이 gauge가 갱신되지 않는 판은 연결이 있어도 total이 0이다. 그때는 대기 수를 읽지 못한 것이다.
    waitingAverage: pool.some(({ total }) => total > 0)
      ? average(pool.map(({ waiting }) => waiting))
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
    crowdedRequestSeconds: connections.length ? sum(crowdedMs) / 1_000 : null,
  };
}

const ratioMs = (seconds, count) => (seconds === null || !count ? null : (seconds / count) * 1_000);

/** API histogram으로 본 p95가 드는 칸의 위 끝(초). k6 값에서 계산한 p95와 견주는 데만 쓴다. */
function bucketP95(samples, route) {
  const name = 'api_http_request_duration_seconds_bucket';
  const bounds = new Set(
    Object.keys(withApi(samples).at(-1)?.api ?? {})
      .filter((key) => key.startsWith(`${name}{`))
      .map((key) => labelsOf(key).le),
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

/** 부하가 만든 한도 key의 수. 주소와 경로의 짝마다 생기고, 비밀번호 변경은 계정 몫이 요청마다 하나 더 생긴다. */
function throttleKeys(requests) {
  const pairs = new Map(requests.map(({ slot, path }) => [`${slot} ${path}`, throttlersOf(path)]));
  const changes = requests.filter(({ path }) => path === '/api/auth/change-password');
  return sum([...pairs.values()]) + changes.length;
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

export function measureStage({
  window,
  k6,
  samples: all,
  statements,
  idleBusyAverage: idle,
  steps = 0,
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
    share: databaseShare({ window, requests, samples, connections, statements, idle }),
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
          (request) => limited(request) && !EXPECTED_LIMITS.test(request.operation),
        ).length - (events['stored-before-limit']?.ok ?? 0),
      sampleGaps: gaps(samples, window),
      unpreparedRatio: ready.length
        ? ready.filter(({ outcome }) => outcome !== 'ok').length / ready.length
        : 0,
      rejectedLoginRatio: logins ? (logins.outcomes.rejected ?? 0) / logins.count : 0,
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
      throttleKeys: throttleKeys(requests),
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
  return {
    record: JSON.parse(readFileSync(join(directory, 'stage.json'), 'utf8')),
    k6: await parseK6Lines(createInterface({ input: text, crlfDelay: Infinity })),
    samples: jsonLines(join(directory, 'samples.jsonl')),
    statements: {
      before: jsonLines(join(directory, 'statements-before.jsonl')),
      after: jsonLines(join(directory, 'statements-after.jsonl')),
    },
  };
}
