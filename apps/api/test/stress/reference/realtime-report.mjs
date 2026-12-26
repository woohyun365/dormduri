// 실시간 값의 표. 항목마다 잰 단계가 유효하고 값을 읽었을 때만 '잼'이다. 뜻은 README.md '실시간 값'에 있다.
import { countsText, ms, orUnknown, percent, table } from './markdown.mjs';

/**
 * API 하나의 연결 예산(infra/user-host/api/compose.yml): runtime pool 6, retention worker pool 3, LISTEN 1. API가 세는 pool은 앞 둘의
 * 합이라, runtime과 LISTEN만의 합은 DB가 세는 역할마다의 연결로 따로 본다.
 */
const POOL = 6 + 3;
const LISTEN = 1;
const RUNTIME_ROLE = 6 + LISTEN;

const time = (value) => orUnknown(value, ms);
const none = (counts) => (counts === null ? '모름' : countsText(counts) || '없음');

const delays = ({ p95Ms, maxMs, late }) =>
  `p95 ${time(p95Ms)}·최대 ${time(maxMs)}, 15초 이상 ${late}건`;

/**
 * pool과 LISTEN은 API가 답한 동안의 값이다. 둘이 함께 있는 동안 옛 API는 답하지 않아 runtime 역할의 연결은 DB가 센 합만 있고, 한 API가
 * 넘고 다른 API가 적은 경우는 가리지 못한다. 읽지 못한 값이 있으면 null이다.
 */
function budgetText(instances, runtimeRoleMax, when = '') {
  if ((runtimeRoleMax ?? null) === null) return null;
  if (instances.some(({ poolMax, listenMax }) => poolMax === null || listenMax === null))
    return null;
  const over =
    runtimeRoleMax > RUNTIME_ROLE * instances.length ||
    instances.some(({ poolMax, listenMax }) => poolMax > POOL || listenMax > LISTEN);
  const each = instances.map(
    ({ container, poolMax, listenMax }) => `${container}번 pool ${poolMax}·LISTEN ${listenMax}`,
  );
  return `${each.join(', ')}, ${when}runtime 역할의 연결 합 ${runtimeRoleMax}${over ? ' (예산을 넘음)' : ''}`;
}

const connected = ({ connectedAverage, connectedLeast, losses }) =>
  connectedAverage === null
    ? null
    : `평균 ${connectedAverage.toFixed(1)}명·최소 ${connectedLeast}명, 끊김 ${none(losses)}`;

const arrived = ({ arrivals, clock }) =>
  !arrivals.received || !arrivals.written
    ? null
    : `쓴 ${arrivals.written}건·받은 ${arrivals.received}건, p50 ${time(arrivals.p50Ms)}, ${delays(arrivals)}, 1초 넘음 ${percent(arrivals.overSecondRatio)}, 시계 차이 ${time(clock?.beforeMs ?? null)} → ${time(clock?.afterMs ?? null)}`;

const queued = ({ notifyQueueMax, notifies }) =>
  notifyQueueMax === null || notifies === null
    ? null
    : `최대 ${(notifyQueueMax * 100).toFixed(4)}%, NOTIFY ${[
        ['알림을 만든 명령', notifies.written],
        ['API의 신호', notifies.signals],
        ['instance 사이 전달', notifies.adapter],
      ]
        .map(([name, { calls, totalMs }]) => `${name} ${calls}번(${ms(totalMs)})`)
        .join(', ')}`;

const oneBudget = ({ instances, runtimeRoleMax }) =>
  instances.length === 1 ? budgetText(instances, runtimeRoleMax) : null;
const twoBudget = ({ instances, overlap }) =>
  instances.length === 2
    ? budgetText(instances, overlap?.runtimeRoleMax, '둘이 함께 있던 동안 ')
    : null;

const passedOn = ({ overlap }) =>
  overlap?.viaOldApi.count
    ? `${Math.round(overlap.seconds)}초 동안 옛 API의 연결 ${overlap.viaOldApi.count}건 ${delays(overlap.viaOldApi)}; 새 API의 연결 ${overlap.viaNewApi.count}건`
    : null;

const share = ({ count, blocked }) =>
  `${blocked}/${count}번(${percent(count ? blocked / count : null)})`;
const reconnected = ({ reconnect }) =>
  !reconnect?.lost
    ? null
    : `끊긴 ${reconnect.lost}명 가운데 ${reconnect.reconnected}명이 다시 붙음, 모두 붙은 시간 ${orUnknown(reconnect.allReconnectedSeconds, (value) => `${value.toFixed(0)}초`)}, 네 번에 붙지 못함 ${reconnect.gaveUp}명, 막힌 ticket ${share(reconnect.tickets)}, 막힌 접속 ${share(reconnect.attempts)}(${none(reconnect.reasons)}), 그동안 목록 읽기 성공 ${percent(reconnect.list.okRatio)}·p95 ${time(reconnect.list.p95Ms)}`;

const ITEMS = [
  ['연결 유지(237명)', 'journey-237', connected],
  ['도착 지연', 'journey-237', arrived],
  ['NOTIFY 대기열', 'journey-237', queued],
  ['한 API의 DB 연결', 'journey-237', oneBudget],
  ['두 API의 DB 연결', 'two-apis', twoBudget],
  ['두 API 사이의 전달', 'two-apis', passedOn],
  ['한 주소 60명 다시 붙기', 'reconnect-60', reconnected],
];

function item(stages, [name, wanted, show]) {
  const values = stages
    .filter(
      ({ stage, invalid, measured }) => stage === wanted && !invalid.length && measured.realtime,
    )
    .flatMap(({ id, measured }) => {
      const value = show(measured.realtime);
      return value === null ? [] : [`${id} ${value}`];
    });
  return [name, values.length ? '잼' : '못 잼', values.join('; ')];
}

const recheck = (value) =>
  orUnknown(
    value,
    ({ count, averageMs, p95BucketSeconds }) =>
      `${count}번·평균 ${ms(averageMs)}·p95 ${orUnknown(p95BucketSeconds, (bound) => `${bound}초 이하`)}`,
  );

/** 회원이 있는 단계가 하나도 없으면 빈 목록이다. */
export function realtimeSections(stages) {
  const measured = stages.filter((stage) => stage.measured.realtime);
  if (!measured.length) return [];
  return [
    '## 실시간 값',
    table(
      ['항목', '답', '값'],
      ITEMS.map((entry) => item(measured, entry)),
    ),
    '## 회원과 알림',
    table(
      [
        ...['단계', '회원', '연결된 수', '열리지 못함', 'API가 닫은 이유', 'API가 거절한 이유'],
        ...['도착', '60초 재검증'],
      ],
      measured.map(({ id, measured: { realtime } }) => [
        id,
        realtime.members,
        connected(realtime) ?? '모름',
        none(realtime.failures),
        none(realtime.closes),
        none(realtime.rejections),
        arrived(realtime) ?? '모름',
        recheck(realtime.recheck),
      ]),
    ),
    [
      '- 알림은 참조 host의 명령이 만든다. 신고를 접수하는 요청처럼 사용자 요청이 만드는 몫은 들어 있지 않다.',
      '- API를 바꾸는 단계에서 옛 API는 작업을 넘긴 뒤 지표를 내지 않는다. 그동안의 연결된 수·닫은 이유·거절·재검증은 빠져 있다.',
      '- 연결이 끊긴 회원에게 쓴 알림은 쓴 수에만 있다. 그 회원은 다시 붙은 뒤 목록에서 읽는다.',
      '- 공지가 없는 DB다. 공지 읽기는 API가 30초 동안 다시 쓰는 답을 준다.',
      '- 문의가 없는 회원이다. 내 문의 목록은 빈 목록을 읽은 값이다.',
      '- Web이 연결 실패를 알리는 요청은 보내지 않는다.',
      '- 도착 지연은 두 host의 시계로 재므로 시계 차이만큼 다를 수 있다.',
    ].join('\n'),
  ];
}
