// 운영 기초 화면과 실시간 연결 단계의 판정: 통과 기준, 다시 해 보기, 닫힌 화면 규칙, 전체 시간 상한, 쓰는 요청이 없음, 출력 분류.
// 실제 socket의 판정은 realtime-smoke.test.mjs가, 로그인 흐름과 이어지는 자리는 auth-smoke.test.mjs가 지킨다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';

import { FAILURE_KINDS } from './auth-smoke.mjs';
import { INGRESS_SMOKE_CASES } from './ingress-smoke.mjs';
import {
  opensToWeb,
  opsOutputLines,
  opsSummaryLine,
  runOpsSmoke,
  SURFACE_READS,
  TICKET_PATH,
} from './ops-smoke.mjs';
import { FOREIGN_ORIGIN } from './realtime-smoke.mjs';

const ORIGIN = 'https://dormduri.example';
const SOCKET_ORIGIN = 'https://socket.dormduri.example';
const TICKET = 'ticket-value-that-stays-secret';
const ITEMS = [
  'notifications',
  'unread-count',
  'support-tickets',
  'enforcements',
  'notices',
  'faq',
  'realtime',
  'foreign-origin',
];
const CLOSED = { status: 503, json: { status: 'coming-soon' }, closed: true };
const throwing = (kind) => () => {
  throw Object.assign(new Error(kind), { kind });
};

// 빈 운영 화면. answers[path]는 응답이나 (몇 번째 요청인지) => 응답이다.
function surfaces(answers = {}, { sockets = ['admitted'], upgrades } = {}) {
  const calls = [];
  const opened = [];
  const slept = [];
  const upgradedAt = [];
  const at = (list, index) => list[Math.min(index, list.length - 1)];
  const refused = { status: 400, body: 'Forbidden' };
  let upgraded = 0;
  return {
    calls,
    opened,
    slept,
    upgradedAt,
    options: {
      origin: ORIGIN,
      sleep: async (ms) => void slept.push(ms),
      request: async (call) => {
        calls.push(call);
        const answer = answers[call.path];
        const nth = calls.filter(({ path }) => path === call.path).length;
        if (answer) return typeof answer === 'function' ? answer(nth) : answer;
        if (call.path === TICKET_PATH)
          return {
            status: 201,
            json: { ticket: `${TICKET}-${nth}`, socketOrigin: SOCKET_ORIGIN },
            closed: false,
          };
        const json = call.path.endsWith('/unread-count') ? { unreadCount: 0 } : { items: [] };
        return { status: 200, json, closed: false };
      },
      openNamespace: async (options) => {
        opened.push(options);
        return at(sockets, opened.length - 1);
      },
      requestUpgrade: async (options) => {
        assert.equal(options.webOrigin, FOREIGN_ORIGIN);
        upgradedAt.push(options.socketOrigin);
        upgraded += 1;
        return at(upgrades ?? [refused], upgraded - 1);
      },
    },
  };
}
const run = (fake, options = {}) => runOpsSmoke({ ...fake.options, ...options });
const results = ({ items }) => Object.fromEntries(items.map(({ name, result }) => [name, result]));
const all = (result, changed = {}) => ({
  ...Object.fromEntries(ITEMS.map((name) => [name, result])),
  ...changed,
});

test('empty surfaces pass, and nothing is written except one connection ticket', async () => {
  const fake = surfaces();
  const result = await run(fake);
  assert.deepEqual(
    result.items.map(({ name }) => name),
    ITEMS,
  );
  assert.deepEqual(results(result), all('ok'));
  assert.equal(result.failure, null);
  assert.deepEqual(
    fake.calls.filter(({ method }) => method !== 'GET').map(({ method, path }) => [method, path]),
    [['POST', TICKET_PATH]],
  );
  assert.deepEqual(
    fake.calls.filter(({ signedIn }) => !signedIn).map(({ path }) => path),
    ['/api/notices', '/api/support/faq'],
  );
  assert.equal(fake.opened.length, 1);
  assert.equal(fake.opened[0].namespace, '/notifications');
  assert.equal(fake.opened[0].webOrigin, ORIGIN);
  assert.equal(fake.opened[0].socketOrigin, SOCKET_ORIGIN, 'the address of the ticket answer');
  assert.equal(fake.upgradedAt.at(-1), SOCKET_ORIGIN);
  assert.deepEqual(fake.slept, []);
});

test.each([
  ['a server error', { status: 500, json: null, closed: false }, 'surface-read'],
  ['a refusal', { status: 403, json: { success: false }, closed: false }, 'surface-read'],
  ['a 200 without the list', { status: 200, json: { ok: true }, closed: false }, 'surface-read'],
  ['a 200 without JSON', { status: 200, json: null, closed: false }, 'surface-read'],
  [
    'a 503 that is not the closed answer',
    { status: 503, json: null, closed: false },
    'surface-read',
  ],
  ['no answer in time', throwing('timeout'), 'timeout'],
  ['a broken connection', throwing('server'), 'surface-read'],
])(
  'a read that ends twice in %s fails, and the other items are still checked',
  async (_name, answer, kind) => {
    const fake = surfaces({ '/api/support/tickets': answer });
    const result = await run(fake);
    assert.deepEqual(results(result), all('ok', { 'support-tickets': `failed:${kind}` }));
    assert.deepEqual(result.failure, { item: 'support-tickets', kind });
    assert.equal(fake.calls.filter(({ path }) => path === '/api/support/tickets').length, 2);
    assert.deepEqual(fake.slept, [3_000]);
  },
);

test('an unread count that is not a number fails', async () => {
  const fake = surfaces({
    '/api/notifications/unread-count': { status: 200, json: { unreadCount: '0' }, closed: false },
  });
  assert.equal(results(await run(fake))['unread-count'], 'failed:surface-read');
});

test('the first notice is read without a session when the list has one, and its failure fails the item', async () => {
  const list = (...ids) => ({
    status: 200,
    json: { items: ids.map((id) => ({ id })) },
    closed: false,
  });
  const detail = (id) => ({ status: 200, json: { notice: { id } }, closed: false });
  const missing = { status: 404, json: { success: false }, closed: false };

  const fake = surfaces({
    '/api/notices': list('notice/1', 'notice-2'),
    '/api/notices/notice%2F1': detail('notice/1'),
  });
  assert.deepEqual(results(await run(fake)), all('ok'));
  assert.deepEqual(
    fake.calls
      .filter(({ path }) => path.startsWith('/api/notices'))
      .map(({ path, signedIn }) => [path, signedIn]),
    [
      ['/api/notices', false],
      ['/api/notices/notice%2F1', false],
    ],
  );

  for (const answer of [missing, detail('another'), CLOSED]) {
    const result = await run(
      surfaces({
        '/api/notices': list('notice-1'),
        '/api/notices?limit=1': list('notice-1'),
        '/api/notices/notice-1': answer,
      }),
    );
    const kind = answer === CLOSED ? 'surface-closed' : 'surface-read';
    assert.deepEqual(results(result), all('ok', { notices: `failed:${kind}` }));
  }
  // 막 내린 공지: API가 옛 목록을 30초 다시 쓰는 동안에도 새 개수의 목록으로 통과한다.
  for (const fresh of [list('notice-2'), list()]) {
    const retracted = surfaces({
      '/api/notices': list('notice-1', 'notice-2'),
      '/api/notices?limit=1': fresh,
      '/api/notices/notice-1': missing,
      '/api/notices/notice-2': detail('notice-2'),
    });
    assert.equal(results(await run(retracted)).notices, 'retried');
  }
  // 상세가 없는 것이 아닌 실패는 같은 목록으로 다시 한다.
  const broken = surfaces({
    '/api/notices': list('notice-1'),
    '/api/notices/notice-1': { status: 500, json: null, closed: false },
  });
  assert.equal(results(await run(broken)).notices, 'failed:surface-read');
  assert.ok(!broken.calls.some(({ path }) => path === '/api/notices?limit=1'));
});

test('an item that passes the second time is a pass that the summary names', async () => {
  const fake = surfaces({
    '/api/enforcements': (nth) =>
      nth === 1
        ? { status: 502, json: null, closed: false }
        : { status: 200, json: { items: [] }, closed: false },
  });
  const result = await run(fake);
  assert.deepEqual(results(result), all('ok', { enforcements: 'retried' }));
  assert.equal(result.failure, null);
  assert.equal(
    opsSummaryLine(result, 'Web CD Auth 단계', FAILURE_KINDS),
    '- Web CD Auth 단계 운영 화면: 통과 — 다시 해 보고 통과: 제재 내역',
  );
});

test('a second connection try takes a new ticket, and two refusals fail', async () => {
  const again = surfaces({}, { sockets: ['closed', 'admitted'] });
  assert.equal(results(await run(again)).realtime, 'retried');
  assert.deepEqual(
    again.opened.map(({ ticket }) => ticket),
    [`${TICKET}-1`, `${TICKET}-2`],
  );
  for (const [outcome, kind] of [
    ['refused', 'realtime'],
    ['closed', 'realtime'],
    ['timeout', 'timeout'],
  ]) {
    const result = await run(surfaces({}, { sockets: [outcome] }));
    assert.deepEqual(results(result), all('ok', { realtime: `failed:${kind}` }), outcome);
  }
});

test('a ticket answer without a ticket or a socket address fails before any connection', async () => {
  for (const answer of [
    { status: 500, json: null, closed: false },
    { status: 201, json: { socketOrigin: ORIGIN }, closed: false },
    { status: 201, json: { ticket: TICKET, socketOrigin: 'not an address' }, closed: false },
  ]) {
    const fake = surfaces({ [TICKET_PATH]: answer });
    assert.equal(results(await run(fake)).realtime, 'failed:realtime');
    assert.equal(fake.opened.length, 0);
    assert.deepEqual(fake.upgradedAt, [ORIGIN], 'without a ticket, the public address');
  }
});

test('only the refusal of the API Origin check passes for a foreign Origin', async () => {
  for (const [response, kind] of [
    [{ status: 101, body: '' }, 'realtime'],
    [{ status: 503, body: '{"status":"coming-soon"}' }, 'realtime'],
    [{ status: 404, body: '' }, 'realtime'],
    [{ status: null, failure: 'unreachable' }, 'realtime'],
    [{ status: null, failure: 'timeout' }, 'timeout'],
  ]) {
    const result = await run(surfaces({}, { upgrades: [response] }));
    assert.deepEqual(results(result), all('ok', { 'foreign-origin': `failed:${kind}` }));
  }
});

test('a surface the route table keeps closed is skipped without a request', async () => {
  const cases = INGRESS_SMOKE_CASES.filter(({ path }) => !/notices|realtime/u.test(path));
  const fake = surfaces();
  const result = await run(fake, { cases });
  assert.deepEqual(
    results(result),
    all('ok', { notices: 'skipped', realtime: 'skipped', 'foreign-origin': 'skipped' }),
  );
  assert.equal(result.failure, null);
  assert.equal(
    fake.calls.some(({ path }) => /notices|realtime/u.test(path)),
    false,
  );
  assert.equal(
    opsSummaryLine(result, 'Web CD Auth 단계', FAILURE_KINDS),
    '- Web CD Auth 단계 운영 화면: 통과 — 닫혀 있어 건너뜀: 공지·실시간 연결·허용 밖 Origin 거부',
  );
});

test('the closed answer of an open surface fails, or is skipped for a deploy that may meet a closed ingress', async () => {
  const answers = { '/api/notices': CLOSED, [TICKET_PATH]: CLOSED };
  const strict = await run(surfaces(answers));
  assert.deepEqual(
    results(strict),
    all('ok', { notices: 'failed:surface-closed', realtime: 'failed:surface-closed' }),
  );
  assert.deepEqual(strict.failure, { item: 'notices', kind: 'surface-closed' });

  const lenient = surfaces(answers);
  const result = await run(lenient, { closedSurface: 'skip' });
  assert.deepEqual(
    results(result),
    all('ok', { notices: 'skipped', realtime: 'skipped', 'foreign-origin': 'skipped' }),
  );
  assert.equal(result.failure, null);
  assert.deepEqual(lenient.slept, [], 'a closed surface is not tried again');

  const broken = await run(
    surfaces({ '/api/notices': { status: 500, json: null, closed: false } }),
    {
      closedSurface: 'skip',
    },
  );
  assert.equal(results(broken).notices, 'failed:surface-read');
  await assert.rejects(
    run(surfaces(), { closedSurface: 'ignore' }),
    /unknown closed surface rule/u,
  );
});

test('no new try starts after the time budget, and what was not checked fails', async () => {
  let clock = 0;
  const fake = surfaces({
    '/api/notifications': () => {
      clock += 60_000;
      return throwing('timeout')();
    },
  });
  const result = await run(fake, { now: () => clock, budgetMs: 120_000 });
  assert.deepEqual(results(result), all('failed:timeout'));
  assert.deepEqual(
    fake.calls.map(({ path }) => path),
    ['/api/notifications', '/api/notifications'],
  );
});

test('an error that is not a request failure is not read as one', async () => {
  const fake = surfaces({
    '/api/notices': () => {
      throw new TypeError('a defect of the check');
    },
  });
  await assert.rejects(run(fake), TypeError);
});

test('the output names items and kinds only', async () => {
  const fake = surfaces(
    { '/api/notices': { status: 500, json: { detail: 'response body' }, closed: false } },
    { sockets: ['refused'] },
  );
  const result = await run(fake);
  const lines = opsOutputLines(result);
  assert.deepEqual(lines, [
    'ops-smoke item=notifications result=ok',
    'ops-smoke item=unread-count result=ok',
    'ops-smoke item=support-tickets result=ok',
    'ops-smoke item=enforcements result=ok',
    'ops-smoke item=notices result=failed:surface-read',
    'ops-smoke item=faq result=ok',
    'ops-smoke item=realtime result=failed:realtime',
    'ops-smoke item=foreign-origin result=ok',
    'ops-smoke outcome=failed',
  ]);
  const summary = opsSummaryLine(result, 'Auth 합성 점검', FAILURE_KINDS);
  assert.equal(
    summary,
    '- Auth 합성 점검 운영 화면: 실패: 공지(화면 읽기 실패)·실시간 연결(실시간 연결 실패)',
  );
  for (const secret of [TICKET, ORIGIN, SOCKET_ORIGIN, 'response body'])
    assert.equal([...lines, summary].join('\n').includes(secret), false, secret);

  assert.deepEqual(opsOutputLines(null), ['ops-smoke outcome=not-run']);
  assert.equal(
    opsSummaryLine(null, 'Auth 합성 점검', FAILURE_KINDS),
    '- Auth 합성 점검 운영 화면: 돌지 않음(로그인 흐름이 먼저 끝남)',
  );
});

// 경로 이름이 바뀌어 표에서 사라지면 '닫힘'으로 읽혀 조용히 건너뛴다. 표에 그 경로가 있는지 여기서 지킨다.
test('the route table has a serving case for every request of the check', () => {
  const requests = [
    ...SURFACE_READS.flatMap(({ path, detail }) => [
      ['GET', path],
      ...(detail ? [['GET', detail.path('notice-1')]] : []),
    ]),
    ['POST', TICKET_PATH],
  ];
  for (const [method, path] of requests) {
    const found = INGRESS_SMOKE_CASES.some(
      (item) =>
        item.mode === 'serving' &&
        (item.method ?? 'GET') === method &&
        item.path.split('?')[0] === path,
    );
    assert.ok(found, `${method} ${path}`);
  }
  assert.equal(opensToWeb(INGRESS_SMOKE_CASES, 'POST', '/api/notifications'), false);
});

// 외부 smoke와 매시 점검 job은 pnpm install을 하지 않는다. 경로 표를 거쳐 package 하나라도 불러오면 배포가 되돌아간다.
test('the check loads only Node built-ins and repository files', () => {
  const packages = [];
  const seen = new Set();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    for (const [, name] of readFileSync(url, 'utf8').matchAll(
      /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/gu,
    )) {
      if (name.startsWith('.')) visit(new URL(name, url));
      else if (!name.startsWith('node:'))
        packages.push(`${url.pathname.split('/').at(-1)}: ${name}`);
    }
  };
  visit(new URL('./auth-smoke.mjs', import.meta.url));
  assert.ok([...seen].some((href) => href.endsWith('/ingress-smoke.mjs')));
  assert.deepEqual(packages, []);
});
