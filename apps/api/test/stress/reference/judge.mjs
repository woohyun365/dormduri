// Redis 도입 기준 다섯의 판정. 값만 받아 '걸림'·'안 걸림'·'못 잼'을 낸다. 읽지 못한 값은 0으로 보지 않고 '못 잼'으로 낸다.
// 기준의 뜻과 재는 방법은 README.md '판정'에 있다.

const HIT = '걸림';
const CLEAR = '안 걸림';
const UNKNOWN = '못 잼';

const CPU_PERCENT = 70;
const CREDITS_EARNED_PER_HOUR = 12;
const CREDITS_NET_PER_HOUR = 12;
const POOL_BUSY = 5;
const DATABASE_CONNECTIONS = 63;
/** 참조 환경에 없는 백오피스 API가 운영에서 쓰는 연결 수. */
const BACKOFFICE_CONNECTIONS = 7;
const WRITE_P95_MS = 300;
/** code 요청은 API가 400 ms 뒤에 답한다. timer 오차 20 ms를 더한 값을 넘을 때만 처리가 느린 것이다. */
const CODE_REQUEST_P95_MS = 420;
const CODE_REQUEST_MINIMUM_SECONDS = 0.4;
const HASH_QUEUE_LIMIT_SECONDS = 2;
const CONFLICT_RATIO = 0.001;
const FAILURE_RATIO = 0.01;
const INSTANCE_P95_MS = 1_500;
const LOAD_CPU_PERCENT = 80;
const UNPREPARED_RATIO = 0.01;
const REJECTED_LOGIN_RATIO = 0.01;
const FIVE_MINUTES_MS = 300_000;
const SAMPLE_MS = 5_000;

const result = (verdict, value, note = '') => ({ verdict, value, note });
const known = (...values) => values.every((value) => Number.isFinite(value));
const sum = (values) => values.reduce((total, value) => total + value, 0);

/** 구간 안에 온전히 든 period 값. 하나라도 비면 null이다. */
function completePoints(points, { from, to }, periodSeconds) {
  const step = periodSeconds * 1_000;
  const [start, end] = [Date.parse(from), Date.parse(to)];
  const slots = new Map(points.map(({ at, value }) => [Math.floor(Date.parse(at) / step), value]));
  const values = [];
  for (let slot = Math.ceil(start / step); (slot + 1) * step <= end; slot += 1) {
    if (!known(slots.get(slot))) return null;
    values.push(slots.get(slot));
  }
  return values;
}

export function judgeCpu({ points, from, to }) {
  const values = completePoints(points, { from, to }, 60);
  if (!values || values.length < 5)
    return result(UNKNOWN, null, 'RDS CPU 1분 값이 비었거나 5분이 되지 않음');
  const highest = Math.max(
    ...values.slice(4).map((_, index) => sum(values.slice(index, index + 5)) / 5),
  );
  return result(highest >= CPU_PERCENT ? HIT : CLEAR, highest);
}

export function judgeCredit({ points, from, to }) {
  const values = completePoints(points, { from, to }, 300);
  if (values?.length !== 12)
    return result(UNKNOWN, null, 'CPUCreditUsage 5분 값 열둘이 온전하지 않음');
  const net = sum(values) - CREDITS_EARNED_PER_HOUR;
  return result(net > CREDITS_NET_PER_HOUR ? HIT : CLEAR, net);
}

/** 표본(at, busy, total)의 5분 창마다 기준을 넘은 표본의 비율을 센다. */
export function judgeConnections({ samples }) {
  const last = samples.at(-1)?.at;
  const over = samples.map(
    ({ busy, total }) =>
      busy >= POOL_BUSY || total + BACKOFFICE_CONNECTIONS >= DATABASE_CONNECTIONS,
  );
  let highest = null;
  let end = 0;
  let count = 0;
  for (const [start, { at }] of samples.entries()) {
    while (end < samples.length && samples[end].at < at + FIVE_MINUTES_MS)
      count += Number(over[end++]);
    // 끝 표본이 창 안에 있으면 그 뒤로는 온전한 5분이 없다.
    if (at + FIVE_MINUTES_MS > last + SAMPLE_MS * 1.5) break;
    highest = Math.max(highest ?? 0, count / (end - start));
    count -= Number(over[start]);
  }
  if (highest === null) return result(UNKNOWN, null, 'DB 표본이 5분을 채우지 못함');
  return result(highest >= 0.9 ? HIT : CLEAR, highest);
}

/**
 * 요청 시간 가운데 DB 연결을 쥐거나 기다린 몫의 범위. 재지 못하는 몫(pool 대기, 로그인 아닌 hash가 줄 선 시간, 일부러 늦춘
 * code 응답)은 한쪽으로 가정하지 않고 아래값과 위값에 나눠 넣는다. pool 대기는 host CPU가 꽉 차 API가 연결을 제때 돌려주지 못할 때도
 * 쌓이므로, 그때 DB가 연결 대부분의 query를 실행하고 있던 몫만 아래값에 넣는다.
 */
export function databaseWaitShare({
  seconds,
  busyAverage,
  waitingAverage,
  databaseWaitingAverage,
  idleBusyAverage,
  apiRequestSeconds,
  hashSeconds,
  codeRequests,
  otherHashQueued,
  dispatcherSeconds,
  crowdedRequestSeconds,
  realtimeSeconds = 0,
}) {
  const unknown = { low: 0, high: 1, share: '모름' };
  if (
    !known(seconds, busyAverage, idleBusyAverage, apiRequestSeconds, hashSeconds) ||
    !known(codeRequests, otherHashQueued, dispatcherSeconds, crowdedRequestSeconds) ||
    !known(realtimeSeconds)
  )
    return unknown;
  const held = busyAverage * seconds;
  const longest = apiRequestSeconds - hashSeconds;
  if (longest <= 0) return unknown;
  const shortest =
    longest -
    codeRequests * CODE_REQUEST_MINIMUM_SECONDS -
    otherHashQueued * HASH_QUEUE_LIMIT_SECONDS;
  const waited = known(waitingAverage) ? waitingAverage * seconds : null;
  const waitedOnDatabase = known(databaseWaitingAverage) ? databaseWaitingAverage * seconds : 0;
  // 요청이 아닌 일이 쥔 시간은 아래값에서만 뺀다. 위값은 커질 수만 있어 '절반 미만'으로 잘못 읽지 않는다.
  const notRequests = dispatcherSeconds + realtimeSeconds + idleBusyAverage * seconds;
  const low = Math.min(1, Math.max(0, held + waitedOnDatabase - notRequests) / longest);
  const high =
    shortest <= 0 ? 1 : Math.min(1, (held + (waited ?? crowdedRequestSeconds)) / shortest);
  return { low, high, share: low >= 0.5 ? '절반 이상' : high < 0.5 ? '절반 미만' : '모름' };
}

/** 지연이 기준을 넘었고 그 원인이 DB인지. 원인을 가리지 못하면 '못 잼'이다. */
const byShare = (share, value) =>
  share === '절반 이상'
    ? result(HIT, value)
    : share === '절반 미만'
      ? result(CLEAR, value, '지연은 넘었으나 DB 대기가 절반 미만')
      : result(UNKNOWN, value, '지연은 넘었으나 DB 대기 몫을 가리지 못함');

export function judgeWriteLatency({ operations, share }) {
  if (!operations.length) return result(UNKNOWN, null, '쓰기 작업의 표본이 없음');
  const measured = operations.map((entry) => {
    const { operation, count, p95Ms, routeAverageMs, apiAverageMs, hashAverageMs } = entry;
    if (!count || !known(p95Ms, routeAverageMs, apiAverageMs, hashAverageMs))
      return { operation, ms: null };
    // k6가 잰 시간에는 BFF와 망이 들어 있다. 같은 route의 평균 차이만큼 뺀다.
    const api = p95Ms - Math.max(0, routeAverageMs - apiAverageMs);
    const over =
      operation === 'send-code' ? api > CODE_REQUEST_P95_MS : api - hashAverageMs > WRITE_P95_MS;
    return { operation, ms: api - hashAverageMs, over };
  });
  const missing = measured.filter(({ ms }) => ms === null).map(({ operation }) => operation);
  if (missing.length) return result(UNKNOWN, measured, `표본이 없는 작업: ${missing.join(', ')}`);
  return measured.some(({ over }) => over) ? byShare(share, measured) : result(CLEAR, measured);
}

export function judgeConflicts({ retries, exhausted, deadlocks, renewalConflicts, writes }) {
  if (!known(retries, exhausted, deadlocks, renewalConflicts, writes) || writes <= 0)
    return result(UNKNOWN, null, '충돌 수나 쓰기 요청 수를 읽지 못함');
  const ratio = (retries + exhausted + deadlocks + renewalConflicts) / writes;
  return result(
    ratio >= CONFLICT_RATIO ? HIT : CLEAR,
    ratio,
    '그 밖 조건부 갱신이 0행이 된 수는 내는 metric이 없어 들어 있지 않음',
  );
}

/** 1분 값이 5분 넘게(온전한 1분 여섯) 이어서 기준을 넘었는지. */
function overFiveMinutes(minutes) {
  let run = 0;
  return minutes.some(({ count, failed, p95Ms }) => {
    const over = count > 0 && (failed / count >= FAILURE_RATIO || p95Ms > INSTANCE_P95_MS);
    run = over ? run + 1 : 0;
    return run >= 6;
  });
}

/** minutes는 hash를 부르지 않는 인증 요청의 1분 값, compared는 hash가 없는 비교 구간의 같은 값(돌리지 않았으면 null). */
export function judgeInstance({ minutes, share, compared }) {
  const done = (verdict, note, needsComparison = false) => ({
    ...result(verdict, minutes, note),
    needsComparison,
  });
  if (minutes.length < 6) return done(UNKNOWN, '재는 구간이 6분보다 짧음');
  if (!overFiveMinutes(minutes)) return done(CLEAR, '');
  if (share === '절반 이상') return done(CLEAR, 'DB가 원인이라 기준 1~4가 받음');
  if (!compared) return done(UNKNOWN, '비교 구간을 돌리지 않음', true);
  if (compared.length < 6) return done(UNKNOWN, '비교 구간이 6분보다 짧음', true);
  if (!overFiveMinutes(compared)) return done(CLEAR, 'hash CPU가 원인');
  return share === '절반 미만' ? done(HIT, '') : done(UNKNOWN, 'DB 대기 몫을 가리지 못함');
}

/** 이 단계의 값을 쓰지 못하는 이유. 비어 있으면 쓴다. 읽지 못한 값도 이유다. */
export function invalidReasons({
  completed,
  imagesMatch,
  loadCpuMaxPercent,
  droppedIterations,
  limitedJourneyRequests,
  sampleGaps,
  missingAwsPeriods,
  burstEmptied,
  unpreparedRatio,
  rejectedLoginRatio,
  entrySignalsLeftOut,
  rehearsal,
}) {
  const zero = (value) => value === 0;
  return [
    [completed === true, '단계가 끝까지 가지 않음'],
    [imagesMatch === true, 'image digest가 다르거나 읽지 못함'],
    [
      known(loadCpuMaxPercent) && loadCpuMaxPercent <= LOAD_CPU_PERCENT,
      '부하 host CPU가 80%를 넘었거나 읽지 못함',
    ],
    [zero(droppedIterations), '보내지 못한 반복이 있음'],
    [zero(limitedJourneyRequests), '정상 섞음이 IP 제한에 걸림'],
    [zero(sampleGaps), '표본이 1분 넘게 빔'],
    [zero(missingAwsPeriods), 'AWS 지표에 빈 구간이 있음'],
    [burstEmptied === false, '참조 host의 CPU burst가 0이 되었거나 읽지 못함'],
    [
      known(unpreparedRatio) && unpreparedRatio <= UNPREPARED_RATIO,
      '정한 시각까지 준비하지 못한 가상 사용자가 1%를 넘음',
    ],
    [
      known(rejectedLoginRatio) && rejectedLoginRatio <= REJECTED_LOGIN_RATIO,
      '맞는 비밀번호의 로그인이 1% 넘게 거부됨(계정이 없거나 잠김)',
    ],
    [zero(entrySignalsLeftOut), '방문 신호를 세지 않았거나 그 수를 읽지 못함'],
    [rehearsal === false, '배선 확인이라 판정하지 않음'],
  ]
    .filter(([holds]) => !holds)
    .map(([, reason]) => reason);
}

/** 같은 단계를 되풀이한 판정을 하나로 모은다. 둘이 다르면 세 번째를 돌리고, 둘 이상이 같은 쪽일 때만 그 판정을 쓴다. */
export function decideRepeats(verdicts) {
  const agreed = [HIT, CLEAR].find(
    (verdict) => verdicts.filter((entry) => entry === verdict).length >= 2,
  );
  return { verdict: agreed ?? UNKNOWN, needsAnother: !agreed && verdicts.length < 3 };
}
