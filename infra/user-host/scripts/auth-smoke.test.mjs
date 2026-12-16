import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'vitest';

import {
  AUTH_CLOSED_RESPONSE,
  AUTH_COOKIE_NAMES,
  AUTH_SMOKE_PATHS,
  cookieAttributeProblems,
  FORCED_FAILURE_PATH,
  outputLines,
  parseSetCookie,
  randomPassword,
  runAuthSmoke,
  summaryLine,
} from './auth-smoke.mjs';
import { evaluate, readAction } from './cd-workflow-text.mjs';
import { loadIngressResponses } from './ingress-responses.mjs';
import { INGRESS_SMOKE_CASES } from './ingress-smoke.mjs';
import { openedBffRoutes, readWebRoutes } from './web-routes.mjs';

const EMAIL = 'success+fakelabel0123456789ab@simulator.amazonses.com';
const ORIGINAL = 'original-password-value-0001';
const NEXT = 'generated-password-value-0002';
const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=lax';

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
// Auth 닫힘 응답은 ingress 원본 표의 행 그대로 낸다(가짜 BFF가 smoke와 같은 literal을 따로 갖지 않게).
const CLOSED_ROW = loadIngressResponses(REPO_ROOT).rows.find((row) => row.id === 'api-coming-soon');

// 가짜 Web BFF: 비밀번호 하나와 발급한 token 집합. override(path, call) → 응답이 있으면 그 응답을 낸다.
function fakeBff({
  closed = false,
  override = () => null,
  cookie = (name, value) => `${name}=${value}; ${ATTRIBUTES}`,
} = {}) {
  const state = { password: ORIGINAL, tokens: new Set(), calls: [], counter: 0, requests: [] };
  const reply = (status, json, setCookies = []) => ({
    status,
    headers: { getSetCookie: () => setCookies },
    json: async () => json,
  });
  const issue = () => {
    state.counter += 1;
    const access = `access-${state.counter}`;
    state.tokens.add(access);
    return [
      cookie(AUTH_COOKIE_NAMES[0], access),
      cookie(AUTH_COOKIE_NAMES[1], `renewal-${state.counter}`),
    ];
  };
  const cleared = AUTH_COOKIE_NAMES.map((name) => `${name}=; ${ATTRIBUTES}; Max-Age=0`);
  const fetch = async (url, init) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(init.body);
    const token = /__Host-auth-token=([^;]+)/u.exec(init.headers.cookie ?? '')?.[1];
    state.calls.push(path);
    state.requests.push({ path, headers: init.headers, body });
    const index = state.calls.filter((call) => call === path).length;
    const forced = override(path, index, init);
    if (forced) return typeof forced === 'function' ? forced(reply) : forced;
    if (closed) return reply(CLOSED_ROW.status, JSON.parse(CLOSED_ROW.body));
    const authenticated = token && state.tokens.has(token);
    switch (path) {
      case AUTH_SMOKE_PATHS.session:
        return reply(200, { status: authenticated ? 'authenticated' : 'unauthenticated' });
      case AUTH_SMOKE_PATHS.login:
        if (body.email !== EMAIL || body.password !== state.password)
          return reply(401, { success: false, code: 'AUTH_INVALID_CREDENTIALS' });
        return reply(200, { success: true }, issue());
      case AUTH_SMOKE_PATHS.changePassword:
        if (!authenticated)
          return reply(401, { success: false, code: 'AUTH_REAUTHENTICATION_REQUIRED' });
        if (body.currentPassword !== state.password)
          return reply(400, { success: false, code: 'AUTH_CURRENT_PASSWORD_INVALID' });
        state.password = body.newPassword;
        state.tokens.delete(token);
        return reply(200, { success: true }, issue());
      case AUTH_SMOKE_PATHS.logout:
        state.tokens.delete(token);
        return reply(200, { success: true }, cleared);
      default:
        return reply(404, null);
    }
  };
  return { state, fetch };
}

const run = (server, options = {}) =>
  runAuthSmoke({
    mode: 'deploy',
    origin: 'https://dormduri.example',
    email: EMAIL,
    password: ORIGINAL,
    fetch: server.fetch,
    newPassword: () => NEXT,
    timeoutMs: 50,
    ...options,
  });
const failed =
  (path, at, status = 500, json = null) =>
  (requested, index) =>
    requested === path && index === at
      ? { status, headers: { getSetCookie: () => [] }, json: async () => json }
      : null;

test('the deploy flow changes the password, logs in with it and puts the original back', async () => {
  const server = fakeBff();
  const result = await run(server);
  assert.equal(result.outcome, 'passed');
  assert.deepEqual(
    result.steps.map(({ name, result: outcome }) => `${name}:${outcome}`),
    [
      'session-probe:ok',
      'login:ok',
      'session:ok',
      'change-password:ok',
      'logout:ok',
      'login-new-password:ok',
      'change-password-back:ok',
      'logout-after-restore:ok',
    ],
  );
  assert.equal(server.state.password, ORIGINAL);
  // 같은 사이트 요청 머리(BFF 요청 검사)와 JSON 본문.
  for (const { headers } of server.state.requests) {
    assert.equal(headers.origin, 'https://dormduri.example');
    assert.equal(headers['sec-fetch-site'], 'same-origin');
  }
  assert.deepEqual(server.state.requests[1].body, {
    email: EMAIL,
    password: ORIGINAL,
    rememberMe: false,
  });
  assert.equal(summaryLine(result, 'Web CD Auth 단계'), '- Web CD Auth 단계: 통과');
});

test('the login mode logs in, reads the session and logs out without touching the password', async () => {
  const server = fakeBff();
  const result = await run(server, { mode: 'login' });
  assert.equal(result.outcome, 'passed');
  assert.deepEqual(server.state.calls, [
    AUTH_SMOKE_PATHS.session,
    AUTH_SMOKE_PATHS.login,
    AUTH_SMOKE_PATHS.session,
    AUTH_SMOKE_PATHS.logout,
  ]);
});

test('a closed Auth path skips the deploy flow but fails a switched-on check', async () => {
  const server = fakeBff({ closed: true });
  const skipped = await run(server);
  assert.equal(skipped.outcome, 'skipped');
  assert.deepEqual(server.state.calls, [AUTH_SMOKE_PATHS.session]);
  assert.equal(summaryLine(skipped, 'API CD Auth 단계'), '- API CD Auth 단계: 건너뜀(Auth 닫힘)');
  const check = await run(fakeBff({ closed: true }), { mode: 'login' });
  assert.deepEqual(check.failure, { step: 'session-probe', kind: 'closed' });
  // 503이라도 '준비 중' JSON이 아니면 닫힘이 아니라 서버 오류다.
  const down = await run(
    fakeBff({ override: failed(AUTH_SMOKE_PATHS.session, 1, 503, { status: 'unavailable' }) }),
  );
  assert.deepEqual(down.failure, { step: 'session-probe', kind: 'server' });
  // 계정 secret이 아직 없으면: 닫힌 Auth는 그대로 건너뛰고, 열린 Auth는 로그인 전에 config 실패다.
  const unset = await run(fakeBff({ closed: true }), { email: '', password: '' });
  assert.equal(unset.outcome, 'skipped');
  const openUnset = fakeBff();
  const missing = await run(openUnset, { email: '', password: '' });
  assert.deepEqual(missing.failure, { step: 'credentials', kind: 'config' });
  assert.deepEqual(openUnset.state.calls, [AUTH_SMOKE_PATHS.session]);
  assert.match(summaryLine(missing, 'Web CD Auth 단계'), /실패\(credentials 계정 secret 없음\)$/u);
});

test('failures are classified as auth, server, timeout or cookie without a restore before the change', async () => {
  const wrong = await run(fakeBff(), { password: 'not-the-password-0000' });
  assert.deepEqual(wrong.failure, { step: 'login', kind: 'auth' });
  assert.equal(wrong.passwordMayDiffer, false);
  const server = fakeBff({ override: failed(AUTH_SMOKE_PATHS.session, 2, 502) });
  const broken = await run(server);
  assert.deepEqual(broken.failure, { step: 'session', kind: 'server' });
  assert.equal(server.state.calls.includes(AUTH_SMOKE_PATHS.changePassword), false);
  const hanging = fakeBff({
    override: (path, index, init) =>
      path === AUTH_SMOKE_PATHS.login
        ? new Promise((_, reject) =>
            init.signal.addEventListener('abort', () => reject(init.signal.reason)),
          )
        : null,
  });
  const slow = await run(hanging);
  assert.deepEqual(slow.failure, { step: 'login', kind: 'timeout' });
  const unreachable = await run({
    fetch: async () => {
      throw new TypeError('fetch failed');
    },
  });
  assert.deepEqual(unreachable.failure, { step: 'session-probe', kind: 'server' });
  const forced = fakeBff();
  const forcedResult = await run(forced, { mode: 'login', forceFailure: true });
  assert.deepEqual(forcedResult.failure, { step: 'session-probe', kind: 'server' });
  assert.deepEqual(forced.state.calls, [FORCED_FAILURE_PATH]);
});

test('the login cookies must carry the production name and attributes', async () => {
  for (const [label, cookie] of [
    ['no HttpOnly', (name, value) => `${name}=${value}; Path=/; Secure; SameSite=Lax`],
    ['no Secure', (name, value) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax`],
    ['SameSite None', (name, value) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=None`],
    ['Domain', (name, value) => `${name}=${value}; ${ATTRIBUTES}; Domain=dormduri.example`],
    ['other path', (name, value) => `${name}=${value}; Path=/api; HttpOnly; Secure; SameSite=Lax`],
    ['development name', (name, value) => `${name.replace('__Host-', '')}=${value}; ${ATTRIBUTES}`],
  ]) {
    const result = await run(fakeBff({ cookie }));
    assert.deepEqual(result.failure, { step: 'login', kind: 'cookie' }, label);
  }
  assert.deepEqual(
    cookieAttributeProblems([parseSetCookie(`__Host-auth-token=a; ${ATTRIBUTES}`)]),
    ['__Host-auth-renewal-token: missing'],
  );
});

test('a failure after the change restores the original password in place', async () => {
  const server = fakeBff({ override: failed(AUTH_SMOKE_PATHS.login, 2, 502) });
  const result = await run(server);
  assert.deepEqual(result.failure, { step: 'login-new-password', kind: 'server' });
  assert.equal(result.passwordMayDiffer, false);
  assert.equal(server.state.password, ORIGINAL);
  // 바꾸는 요청이 거부되면(바뀌지 않음) 원래 비밀번호로 로그인되는 것을 확인하고 끝난다.
  const refused = fakeBff({
    override: failed(AUTH_SMOKE_PATHS.changePassword, 1, 400, {
      success: false,
      code: 'AUTH_PASSWORD_POLICY_VIOLATION',
    }),
  });
  const policy = await run(refused);
  assert.deepEqual(policy.failure, { step: 'change-password', kind: 'auth' });
  assert.equal(policy.passwordMayDiffer, false);
  assert.equal(refused.state.password, ORIGINAL);
});

test('a failed restore reports that the stored password may differ', async () => {
  // 바꾼 뒤 BFF가 멈추면 되돌리지 못한다.
  const down = fakeBff({
    override: (path, index) => {
      if (path === AUTH_SMOKE_PATHS.logout) return failed(path, index, 502)(path, index);
      if (path === AUTH_SMOKE_PATHS.login && index >= 2)
        return failed(path, index, 502)(path, index);
      return null;
    },
  });
  const result = await run(down);
  assert.deepEqual(result.failure, { step: 'logout', kind: 'server' });
  assert.equal(result.passwordMayDiffer, true);
  assert.equal(down.state.password, NEXT);
  assert.equal(
    summaryLine(result, 'Web CD Auth 단계'),
    '- Web CD Auth 단계: 실패(logout 서버 오류) — 저장된 비밀번호와 다를 수 있음(VP-28 회전 복구)',
  );
  assert.match(outputLines(result).at(-1), /outcome=failed kind=server password=may-differ$/u);
});

test('no output line or summary carries the address, a password or a cookie value', async () => {
  const results = [
    await run(fakeBff()),
    await run(fakeBff({ closed: true })),
    await run(fakeBff(), { password: 'not-the-password-0000' }),
    await run(fakeBff({ override: failed(AUTH_SMOKE_PATHS.login, 2, 502) })),
  ];
  const text = results
    .flatMap((result) => [...outputLines(result), summaryLine(result, 'label')])
    .join('\n');
  for (const secret of [
    EMAIL,
    'fakelabel',
    ORIGINAL,
    NEXT,
    'not-the-password',
    'access-',
    'renewal-',
  ])
    assert.equal(text.includes(secret), false, secret);
  const generated = new Set(Array.from({ length: 20 }, randomPassword));
  assert.equal(generated.size, 20);
  for (const value of generated) assert.match(value, /^[A-Za-z0-9_-]{32}$/u);
});

// CD 외부 smoke action의 Auth 단계: serving mode에 label이 있을 때만 돌고(점검 mode·label 없는 호출은 건너뜀), 계정 값은 env로만
// 받아 run 줄에 식으로 펼치지 않는다.
test('the smoke action runs the Auth step only in serving mode with a label and passes the account through env', () => {
  const repoRoot = resolve(fileURLToPath(new URL('.', import.meta.url)), '../../..');
  const action = readAction(repoRoot, '.github/actions/cd-external-smoke');
  for (const name of ['auth-label', 'auth-email', 'auth-password'])
    assert.equal(action.inputs[name], '', `${name} defaults to empty`);
  assert.ok(action.outputs.has('auth-outcome'));
  const start = action.steps.findIndex((line) => /^ {4}- name: Smoke the Auth flow/u.test(line));
  assert.ok(start > 0, 'the Auth step follows the host smoke');
  let end = start + 1;
  while (end < action.steps.length && !/^ {4}- name: /u.test(action.steps[end])) end += 1;
  const step = action.steps.slice(start, end);
  const condition = step.map((line) => /^ {6}if: (.*)$/u.exec(line)?.[1]).find(Boolean);
  const runs = (mode, label) => evaluate(condition, { inputs: { mode, 'auth-label': label } });
  assert.equal(runs('serving', 'Web CD Auth 단계'), true);
  assert.equal(runs('maintenance', 'API CD Auth 단계'), false);
  assert.equal(runs('serving', ''), false);
  const env = Object.fromEntries(
    step.flatMap((line) => {
      const match = /^ {8}([A-Z_]+): (.*)$/u.exec(line);
      return match ? [[match[1], match[2]]] : [];
    }),
  );
  assert.deepEqual(env, {
    AUTH_SMOKE_EMAIL: '${{ inputs.auth-email }}',
    AUTH_SMOKE_PASSWORD: '${{ inputs.auth-password }}',
    AUTH_LABEL: '${{ inputs.auth-label }}',
  });
  const run = step.find((line) => /^ {6}run: /u.test(line));
  assert.equal(
    run.trim(),
    'run: node infra/user-host/scripts/auth-smoke.mjs --mode=deploy --label="$AUTH_LABEL"',
  );
});

// The ingress forwards the Auth paths the checks call to Web, and answers the forced-failure path (no route) with the closed
// response, so a forced cron run ends as Auth closed. Before the opening ingress, every one of them was closed.
test('the Auth closed response is the ingress api-coming-soon row that the ingress image smoke checks for a closed Auth path', () => {
  assert.deepEqual(AUTH_CLOSED_RESPONSE, {
    status: CLOSED_ROW.status,
    bodyStatus: JSON.parse(CLOSED_ROW.body).status,
  });
  for (const path of [...Object.values(AUTH_SMOKE_PATHS), FORCED_FAILURE_PATH]) {
    assert.ok(path.startsWith('/api/'), path);
  }
  const forcedCase = INGRESS_SMOKE_CASES.find(
    (item) =>
      item.mode === 'serving' && item.method === 'POST' && item.path === FORCED_FAILURE_PATH,
  );
  assert.ok(forcedCase, 'ingress smoke has a serving case for the forced-failure path');
  assert.equal(forcedCase.expect.status, AUTH_CLOSED_RESPONSE.status);
  assert.equal(JSON.parse(forcedCase.expect.json).status, AUTH_CLOSED_RESPONSE.bodyStatus);
  const opened = openedBffRoutes(readWebRoutes(REPO_ROOT)).exact;
  for (const path of Object.values(AUTH_SMOKE_PATHS)) assert.ok(opened.includes(path), path);
  assert.equal(opened.includes(FORCED_FAILURE_PATH), false);
  const loginCase = INGRESS_SMOKE_CASES.find(
    (item) =>
      item.mode === 'serving' && item.method === 'POST' && item.path === AUTH_SMOKE_PATHS.login,
  );
  assert.equal(loginCase?.expect.web, true, 'ingress smoke forwards the Auth login path to Web');
});
