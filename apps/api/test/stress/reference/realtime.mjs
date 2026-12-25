// 회원이 있는 단계의 실시간 값: 연결 수, 알림의 도착 지연, NOTIFY, instance마다의 DB 연결, API를 바꾼 앞뒤. 읽지 못한 값은 0이 아니라
// null로 낸다. 뜻은 README.md '실시간 값'에 있다.
import {
  labelsOf,
  increase,
  percentile,
  seriesNames,
  seriesSum,
  seriesValue,
  statementCost,
} from './measure.mjs';
import { secondsToJoin } from './stages.js';

/** 끝에 쓴 알림은 받기 전에 단계가 끝날 수 있다. */
const TAIL_SECONDS = 30;
/** 발행기의 안전망이 20초마다 돈다. 이만큼 늦으면 신호를 놓친 후보로 센다. */
const LATE_MS = 15_000;
const CONNECTED_RATIO = 0.95;
const SHORT_SAMPLE_RATIO = 0.1;
const WRITTEN_RATIO = 0.95;
const RUNTIME_ROLE = 'dormduri_api';
const RECHECK = 'api_realtime_connection_recheck_duration_seconds';

const sum = (values) => values.reduce((total, value) => total + value, 0);
const peak = (values) => (values.length ? Math.max(...values) : null);
const present = (value) => value !== null;
const time = (value) => (value === undefined ? null : Date.parse(value));

const countBy = (events) => {
  const counted = {};
  for (const { reason } of events) counted[reason] = (counted[reason] ?? 0) + 1;
  return counted;
};

/** 표본마다 떠 있는 API(container 번호 차례)의 값. */
const apisOf = ({ api, apis }) => apis ?? [{ container: 1, values: api ?? {} }];
/** 답한 API만 담는다. 하나라도 답하지 않으면 partial이다(작업을 넘긴 옛 API는 멈출 때까지 지표에 404로 답한다). */
const withApis = (samples) =>
  samples
    .filter(({ source, error }) => source === 'reference' && !error)
    .map((sample) => {
      const all = apisOf(sample);
      const apis = all.filter(({ values }) => Object.keys(values).length);
      return { at: Date.parse(sample.at), apis, partial: apis.length < all.length };
    })
    .filter(({ apis }) => apis.length);
const containersOf = (samples) =>
  [...new Set(samples.flatMap(({ apis }) => apis.map(({ container }) => container)))].sort(
    (left, right) => left - right,
  );
/** 한 API의 표본만 measure.mjs의 모양으로. */
const only = (samples, container) =>
  samples.flatMap(({ at, apis }) =>
    apis
      .filter((one) => one.container === container)
      .map(({ values }) => ({ source: 'reference', at: new Date(at).toISOString(), api: values })),
  );

/** 모든 API의 counter가 는 양. 도중에 뜬 API는 0에서 센다. 한 API라도 읽지 못하면 null이다. */
function increaseOfAll(samples, name, keep) {
  const containers = containersOf(samples);
  if (!containers.length) return null;
  const parts = containers.map((container) => {
    const own = only(samples, container);
    const added = increase(own, name, keep);
    const early = samples[0].apis.some((one) => one.container === container);
    return added === null || early ? added : added + seriesSum(own[0].api, name, keep);
  });
  return parts.every(present) ? sum(parts) : null;
}

/** counter를 label 값마다 나눠 센다. */
function increaseByLabels(samples, name, labels) {
  const text = (own) => labels.map((label) => own[label]).join('/');
  const names = new Set(
    samples.flatMap(({ apis }) =>
      apis.flatMap(({ values }) => seriesNames(values, name).map((key) => text(labelsOf(key)))),
    ),
  );
  if (increaseOfAll(samples, name) === null) return null;
  return Object.fromEntries(
    [...names]
      .map((value) => [value, increaseOfAll(samples, name, (own) => text(own) === value)])
      .filter(([, count]) => count),
  );
}

function instancesOf(samples) {
  return containersOf(samples).map((container) => {
    const own = only(samples, container).map(({ api }) => api);
    const highest = (name, keep) =>
      peak(
        own
          .filter((api) => seriesValue(api, name) !== null)
          .map((api) => seriesSum(api, name, keep)),
      );
    return {
      container,
      poolMax: highest('api_prisma_pool_connections', ({ state }) => state === 'total'),
      listenMax: highest('api_realtime_listen_connected'),
      connectedMax: highest('api_realtime_connected_sockets'),
    };
  });
}

/** 60초마다 instance의 모든 연결을 다시 보는 일. p95는 드는 칸의 위 끝이다. */
function recheckOf(samples) {
  const [count, seconds] = ['count', 'sum'].map((part) =>
    increaseOfAll(samples, `${RECHECK}_${part}`),
  );
  if (!count || seconds === null) return null;
  const bounds = new Set(
    samples.flatMap(({ apis }) =>
      apis.flatMap(({ values }) =>
        seriesNames(values, `${RECHECK}_bucket`).map((key) => Number(labelsOf(key).le)),
      ),
    ),
  );
  const within = (bound) =>
    increaseOfAll(samples, `${RECHECK}_bucket`, ({ le }) => Number(le) === bound);
  return {
    count,
    averageMs: (seconds / count) * 1_000,
    p95BucketSeconds:
      [...bounds]
        .filter(Number.isFinite)
        .sort((left, right) => left - right)
        .find((bound) => within(bound) >= count * 0.95) ?? null,
  };
}

const isNotify = ({ query }) => query.includes('pg_notify(');
const isAdapter = ({ query }) => /^\s*SELECT pg_notify\(\$1, \$2\)\s*$/u.test(query);
const byRuntime = ({ role }) => role === RUNTIME_ROLE;

/** NOTIFY 셋: 알림을 만드는 명령, API가 session·알림에서 보낸 것, instance 사이 전달. */
function notifiesOf({ before, after }) {
  if (!after.length) return null;
  const cost = (keep) => {
    const { calls, totalMs } = statementCost(
      before,
      after,
      (entry) => isNotify(entry) && keep(entry),
    );
    return { calls, totalMs };
  };
  return {
    written: cost((entry) => !byRuntime(entry)),
    signals: cost((entry) => byRuntime(entry) && !isAdapter(entry)),
    adapter: cost((entry) => byRuntime(entry) && isAdapter(entry)),
  };
}

/**
 * 요청이 아닌데 API의 DB 연결을 쥐는 실시간 일의 시간(초): 알림 발행기의 query와 호출마다의 왕복, 연결 판정, 재검증. 알림을 만드는
 * 명령의 INSERT는 다른 role의 연결이라 세지 않는다.
 */
function heldSecondsOf(samples, { before, after }) {
  if (samples.some(({ partial }) => partial)) return null;
  const isPublisher = (entry) =>
    byRuntime(entry) && entry.query.includes('"NotificationOutboxEvent"');
  const parts = [
    after.some(isPublisher) ? statementCost(before, after, isPublisher).heldSeconds : null,
    increaseOfAll(samples, 'api_realtime_connection_judgment_duration_seconds_sum'),
    increaseOfAll(samples, `${RECHECK}_sum`),
  ];
  return parts.every(present) ? sum(parts) : null;
}

const delaysOf = (arrivals) => {
  const delays = arrivals.map(({ ms }) => ms);
  return {
    count: delays.length,
    p95Ms: percentile(delays, 0.95),
    maxMs: percentile(delays, 1),
    late: delays.filter((ms) => ms >= LATE_MS).length,
  };
};

/** 여러 API가 runtime 역할로 쥔 DB 연결(pool과 LISTEN)의 합. API가 스스로 세는 pool에는 다른 역할의 연결도 들어 있다. */
const runtimeRoleMaxOf = (samples) =>
  peak(
    samples.map(({ connections }) =>
      sum(
        Object.entries(connections)
          .filter(([key]) => key.startsWith(`${RUNTIME_ROLE}/`))
          .map(([, count]) => count),
      ),
    ),
  );

/** 두 API가 함께 있던 동안, 보낼 곳을 바꾸기 전에 열린(옛 API에 남은) 연결로 온 알림과 그 뒤에 열린 연결로 온 알림. */
function overlapOf({ arrivals, connections }, databases, rollout) {
  const [from, to] = [time(rollout?.switchedAt), time(rollout?.stopStartedAt)];
  if (!from || !to) return null;
  const key = ({ member, connection }) => `${member}/${connection}`;
  const old = new Set(
    connections
      .filter(({ event, at }) => event === 'opened' && at <= time(rollout.switchStartedAt))
      .map(key),
  );
  const during = arrivals.filter(({ at, ms }) => at - ms >= from && at - ms < to);
  const together = ({ at }) => Date.parse(at) >= from && Date.parse(at) <= to;
  return {
    seconds: (to - from) / 1_000,
    viaOldApi: delaysOf(during.filter((one) => old.has(key(one)))),
    viaNewApi: delaysOf(during.filter((one) => !old.has(key(one)))),
    runtimeRoleMax: runtimeRoleMaxOf(databases.filter(together)),
  };
}

/** 옛 API를 멈춘 뒤 끊긴 회원이 다시 붙는 동안. */
function reconnectOf({ requests, connections }, rollout) {
  const from = time(rollout?.stopStartedAt);
  if (!from) return null;
  const since = ({ at }) => at >= from;
  const after = connections.filter(since);
  const events = (name) => after.filter(({ event }) => event === name);
  const lost = new Set(events('lost').map(({ member }) => member));
  const opened = new Map();
  for (const { member, at } of events('opened'))
    if (lost.has(member) && !opened.has(member)) opened.set(member, at);
  const tickets = requests.filter((one) => since(one) && one.operation === 'member-ticket');
  const list = requests.filter((one) => since(one) && one.operation === 'member-notifications');
  return {
    lost: lost.size,
    tickets: {
      count: tickets.length,
      blocked: tickets.filter(({ outcome }) => outcome !== 'ok').length,
    },
    attempts: { count: events('attempt').length, blocked: events('failed').length },
    reasons: countBy(events('failed')),
    reconnected: opened.size,
    allReconnectedSeconds:
      lost.size && opened.size === lost.size ? (Math.max(...opened.values()) - from) / 1_000 : null,
    gaveUp: new Set(events('gave-up').map(({ member }) => member)).size,
    list: {
      count: list.length,
      okRatio: list.length
        ? list.filter(({ outcome }) => outcome === 'ok').length / list.length
        : null,
      p95Ms: percentile(
        list.map(({ ms }) => ms),
        0.95,
      ),
    },
  };
}

/**
 * startedAt은 부하를 보내기 시작한 때, window는 판정에 쓰는 구간, notifications는 알림을 만든 명령이 초마다 쓴 수와 두 host의 시계 차이,
 * rollout은 API를 바꾼 때들이다.
 */
export function measureRealtime({
  members,
  pace,
  startedAt,
  window,
  k6,
  samples: all,
  statements,
  notifications,
  rollout,
}) {
  const from = Math.max(window.from, startedAt + secondsToJoin(members, pace) * 1_000);
  const to = window.to - TAIL_SECONDS * 1_000;
  // 쓴 수는 초마다 세므로 받은 알림도 쓴 때의 초로 맞춘다.
  const counted = (second) => second * 1_000 >= from && second * 1_000 < to;
  const received = k6.arrivals.filter(({ at, ms }) => counted(Math.floor((at - ms) / 1_000)));
  const written = notifications
    ? sum(
        Object.entries(notifications.written)
          .filter(([second]) => counted(Number(second)))
          .map(([, count]) => count),
      )
    : null;
  const planned = (Math.max(0, to - from) / 1_000 / pace.notificationSeconds) * members;
  const inside = all.filter(
    ({ at }) => Date.parse(at) >= window.from && Date.parse(at) <= window.to,
  );
  const samples = withApis(inside);
  const databases = inside.filter(({ source, error }) => source === 'database' && !error);
  const joined = samples
    .filter(({ at, partial }) => at >= from && !partial)
    .map(({ apis }) =>
      apis.map(({ values }) => seriesValue(values, 'api_realtime_connected_sockets')),
    )
    .filter((values) => values.every(present))
    .map(sum);
  const overSecond = received.filter(({ ms }) => ms > 1_000).length;
  const events = (name) => k6.connections.filter(({ event }) => event === name);
  const refusedTickets = k6.requests.filter(
    ({ operation, outcome }) => operation === 'member-ticket' && outcome !== 'ok',
  );
  const queue = inside
    .map(({ notifyQueue }) => notifyQueue)
    .filter((value) => Number.isFinite(value));
  const { count, ...delays } = delaysOf(received);
  return {
    members,
    connectedAverage: joined.length ? sum(joined) / joined.length : null,
    connectedLeast: joined.length ? Math.min(...joined) : null,
    shortSampleRatio: joined.length
      ? joined.filter((connected) => connected < members * CONNECTED_RATIO).length / joined.length
      : null,
    writtenRatio: written === null || !planned ? null : written / planned,
    connectionProblems: events('failed').length + events('lost').length + refusedTickets.length,
    failures: countBy(events('failed')),
    losses: countBy(events('lost')),
    closes: increaseByLabels(samples, 'api_realtime_connection_closes_total', ['reason']),
    rejections: increaseByLabels(samples, 'api_realtime_rejections_total', ['reason', 'scope']),
    arrivals: {
      written,
      received: count,
      p50Ms: percentile(
        received.map(({ ms }) => ms),
        0.5,
      ),
      ...delays,
      overSecond,
      overSecondRatio: written ? overSecond / written : null,
    },
    clock: notifications?.clock ?? null,
    notifyQueueMax: peak(queue),
    notifies: notifiesOf(statements),
    instances: instancesOf(samples),
    runtimeRoleMax: runtimeRoleMaxOf(databases),
    recheck: recheckOf(samples),
    heldSeconds: heldSecondsOf(samples, statements),
    overlap: overlapOf(k6, databases, rollout),
    reconnect: reconnectOf(k6, rollout),
  };
}

/** 섞음의 회원이 정한 양보다 가벼웠던 이유. 비어 있으면 그 단계의 판정을 쓴다. */
export function lightMixReasons({ shortSampleRatio, writtenRatio, connectionProblems }) {
  const reasons = [];
  if (shortSampleRatio === null) reasons.push('회원의 연결 수를 읽지 못함');
  else if (shortSampleRatio > SHORT_SAMPLE_RATIO)
    reasons.push(
      `회원의 연결이 정한 수보다 적음(${
        connectionProblems
          ? `API: ticket·연결 실패 ${connectionProblems}번`
          : '부하 도구: 회원이 붙지 않음'
      })`,
    );
  if (writtenRatio === null) reasons.push('쓴 알림 수를 읽지 못함');
  else if (writtenRatio < WRITTEN_RATIO)
    reasons.push('쓴 알림이 정한 수의 95%보다 적음(부하 도구: 알림을 만드는 명령)');
  return reasons;
}
