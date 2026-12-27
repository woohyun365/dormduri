// 로그인한 합성 계정으로 운영 기초 화면과 실시간 연결을 확인하는 단계. 배포 뒤 smoke와 매시 점검이 부르는 auth-smoke.mjs가 마지막
// 로그아웃 바로 앞에서 부른다. 의존성 없는 Node module이다.
// - 보는 것: 알림함 목록·안 읽은 수·내 문의 목록·제재 내역, 로그인 없이 공지(있으면 첫 공지의 상세까지)·FAQ 목록, 실시간 연결(연결 표를 받아 붙었다 끊음)과
//   허용 밖 Origin의 거부. 목록은 응답 모양만 보므로 비어 있어도 통과다.
// - 회원 자료를 만들거나 바꾸지 않는다. GET이 아닌 요청은 연결 표 발급 하나다.
// - 화면이 열렸는지는 ingress 경로 표(INGRESS_SMOKE_CASES)로 정한다. 표가 닫은 화면은 건너뛴다. 표는 열렸는데 '준비 중' 응답이 오면
//   closedSurface가 fail이면 실패, skip이면 건너뜀이다. API 배포는 직전 ingress를 만날 수 있고 지난 묶음을 다시 올리면 닫힌 화면이
//   정상이라 skip을 넘긴다.
// - 항목마다 실패하면 잠시 뒤 한 번 더 해 본다. 한 항목이 실패해도 나머지를 모두 본다.
// 결과에는 항목 이름과 분류만 담고 계정·cookie·연결 표·주소·응답 본문을 담지 않는다.
import { INGRESS_SMOKE_CASES } from './ingress-smoke.mjs';
import {
  FOREIGN_ORIGIN,
  foreignOriginProblem,
  openRealtimeNamespace,
  requestRealtimeUpgrade,
} from './realtime-smoke.mjs';

export const CLOSED_SURFACE_RULES = Object.freeze(['fail', 'skip']);
export const REALTIME_NAMESPACE = '/notifications';
export const TICKET_PATH = '/api/realtime/tickets';

const isList = (json) => Array.isArray(json?.items);
export const SURFACE_READS = Object.freeze([
  { name: 'notifications', label: '알림함 목록', path: '/api/notifications', shape: isList },
  {
    name: 'unread-count',
    label: '안 읽은 수',
    path: '/api/notifications/unread-count',
    shape: (json) => Number.isInteger(json?.unreadCount),
  },
  { name: 'support-tickets', label: '내 문의 목록', path: '/api/support/tickets', shape: isList },
  { name: 'enforcements', label: '제재 내역', path: '/api/enforcements', shape: isList },
  {
    name: 'notices',
    label: '공지',
    path: '/api/notices',
    shape: isList,
    signedIn: false,
    detail: {
      // API는 공지 목록을 개수마다 30초 다시 쓴다. 회원 화면이 쓰지 않는 개수라 새로 읽힌다.
      freshList: '/api/notices?limit=1',
      path: (id) => `/api/notices/${encodeURIComponent(id)}`,
      shape: (json, id) => json?.notice?.id === id,
    },
  },
  { name: 'faq', label: 'FAQ 목록', path: '/api/support/faq', shape: isList, signedIn: false },
]);
const ITEM_LABELS = Object.freeze({
  ...Object.fromEntries(SURFACE_READS.map(({ name, label }) => [name, label])),
  realtime: '실시간 연결',
  'foreign-origin': '허용 밖 Origin 거부',
});

// 요청 하나의 제한 시간, 다시 해 보기 전에 쉬는 시간, 점검 전체의 상한이다. 전체 상한은 매시 점검 job의 5분 안에 든다. 연결 뒤 거부를
// 기다리는 시간은 realtime-smoke.mjs가 정한다.
export const REQUEST_TIMEOUT_MS = 10_000;
export const RETRY_DELAY_MS = 3_000;
export const BUDGET_MS = 120_000;

/** 경로 표가 이 요청을 Web으로 넘긴다고 적었는지. */
export const opensToWeb = (cases, method, path) =>
  cases.some(
    (item) =>
      item.mode === 'serving' &&
      (item.method ?? 'GET') === method &&
      item.path.split('?')[0] === path &&
      item.expect.web === true,
  );

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * request({ method, path, signedIn, timeoutMs })는 { status, json, closed }를 주거나 kind(timeout·server)가 있는 오류를 던진다.
 * 결과의 failure는 첫 실패의 { item, kind }이고, 실패가 없으면 null이다.
 */
export async function runOpsSmoke({
  request,
  origin,
  closedSurface = 'fail',
  cases = INGRESS_SMOKE_CASES,
  timeoutMs = REQUEST_TIMEOUT_MS,
  settleMs,
  retryDelayMs = RETRY_DELAY_MS,
  budgetMs = BUDGET_MS,
  now = Date.now,
  sleep = wait,
  openNamespace = openRealtimeNamespace,
  requestUpgrade = requestRealtimeUpgrade,
}) {
  if (!CLOSED_SURFACE_RULES.includes(closedSurface))
    throw new Error(`unknown closed surface rule: ${closedSurface}`);
  const deadline = now() + budgetMs;
  const items = [];

  // attempt()는 통과면 null, 아니면 실패 분류를 준다.
  const check = async (name, open, attempt) => {
    const record = (result) => {
      items.push({ name, result });
      return result;
    };
    if (!open) return record('skipped');
    let kind = 'timeout';
    for (const last of [false, true]) {
      if (now() >= deadline) break;
      kind = await attempt();
      if (kind === null) return record(last ? 'retried' : 'ok');
      if (kind === 'surface-closed' && closedSurface === 'skip') return record('skipped');
      if (!last) await sleep(retryDelayMs);
    }
    return record(`failed:${kind}`);
  };
  const call = async (options) => {
    try {
      const response = await request({ timeoutMs, ...options });
      return response.closed ? { kind: 'surface-closed' } : { kind: null, ...response };
    } catch (error) {
      if (error?.kind === undefined) throw error;
      return { kind: error.kind === 'timeout' ? 'timeout' : 'surface-read' };
    }
  };

  // 목록이 비어 있지 않고 상세를 보는 화면이면 첫 항목의 상세까지 읽는다. 상세가 없으면 막 내린 항목이 옛 목록에 남은 것일 수 있어,
  // 다시 해 볼 때 목록을 새로 읽는다.
  for (const { name, path, shape, signedIn = true, detail } of SURFACE_READS) {
    let listPath = path;
    await check(name, opensToWeb(cases, 'GET', path), async () => {
      const list = await call({ method: 'GET', path: listPath, signedIn });
      if (list.kind) return list.kind;
      if (list.status !== 200 || !shape(list.json)) return 'surface-read';
      if (!detail || list.json.items.length === 0) return null;
      const id = String(list.json.items[0]?.id);
      const read = await call({ method: 'GET', path: detail.path(id), signedIn });
      if (read.status === 404) listPath = detail.freshList;
      return (
        read.kind ?? (read.status === 200 && detail.shape(read.json, id) ? null : 'surface-read')
      );
    });
  }

  let socketOrigin = origin;
  const socketOpen = opensToWeb(cases, 'POST', TICKET_PATH);
  const realtime = await check('realtime', socketOpen, async () => {
    const { kind, json } = await call({ method: 'POST', path: TICKET_PATH, signedIn: true });
    if (kind) return kind === 'surface-read' ? 'realtime' : kind;
    if (typeof json?.ticket !== 'string' || !URL.canParse(json.socketOrigin)) return 'realtime';
    socketOrigin = json.socketOrigin;
    const outcome = await openNamespace({
      socketOrigin,
      webOrigin: origin,
      namespace: REALTIME_NAMESPACE,
      ticket: json.ticket,
      timeoutMs,
      settleMs,
    });
    if (outcome === 'admitted') return null;
    return outcome === 'timeout' ? 'timeout' : 'realtime';
  });
  // 연결 표 경로가 닫혀 건너뛴 ingress는 socket 경로도 닫고 있어 API의 거부를 볼 수 없다.
  await check('foreign-origin', realtime !== 'skipped', async () => {
    const response = await requestUpgrade({
      socketOrigin,
      webOrigin: FOREIGN_ORIGIN,
      timeoutMs,
    });
    if (foreignOriginProblem(response) === null) return null;
    return response.failure === 'timeout' ? 'timeout' : 'realtime';
  });

  const failed = items.find(({ result }) => result.startsWith('failed:'));
  return {
    items,
    failure: failed ? { item: failed.name, kind: failed.result.slice('failed:'.length) } : null,
  };
}

/** 표준 출력 줄: 항목과 분류만. result가 null이면 로그인 흐름이 여기까지 오지 못했다. */
export function opsOutputLines(result) {
  if (!result) return ['ops-smoke outcome=not-run'];
  return [
    ...result.items.map(({ name, result: outcome }) => `ops-smoke item=${name} result=${outcome}`),
    `ops-smoke outcome=${result.failure ? 'failed' : 'passed'}`,
  ];
}

/** run 요약 한 줄. 통과한 것 가운데 다시 해 본 것과 건너뛴 것을 함께 적는다. */
export function opsSummaryLine(result, label, kinds) {
  const line = (text) => `- ${label} 운영 화면: ${text}`;
  if (!result) return line('돌지 않음(로그인 흐름이 먼저 끝남)');
  const labels = (outcome) =>
    result.items.filter((item) => item.result === outcome).map(({ name }) => ITEM_LABELS[name]);
  const failed = result.items
    .filter((item) => item.result.startsWith('failed:'))
    .map((item) => `${ITEM_LABELS[item.name]}(${kinds[item.result.slice('failed:'.length)]})`);
  const skipped = labels('skipped');
  const notes = [
    ['다시 해 보고 통과', labels('retried')],
    ['닫혀 있어 건너뜀', skipped],
  ].flatMap(([title, names]) => (names.length ? [`${title}: ${names.join('·')}`] : []));
  const head = failed.length
    ? `실패: ${failed.join('·')}`
    : skipped.length === result.items.length
      ? '건너뜀'
      : '통과';
  return line([head, ...notes].join(' — '));
}
