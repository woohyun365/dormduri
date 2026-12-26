#!/usr/bin/env node
// 배포 뒤 Auth smoke와 cron 합성 로그인 점검(auth e2e verification D-AEV3·D-AEV4, 카탈로그 VL-28·VL-29·VL-30·VP-27·VP-28).
// 공개 주소의 Web BFF를 합성 계정으로 부른다. 의존성 없는 Node script이고 CD 외부 smoke action과 cron workflow가 부른다.
// - deploy mode: cookie 없이 session을 읽어 ingress '준비 중' JSON 503이면 건너뛴다(Auth 닫힘). 열려 있으면 로그인 → session 읽기
//   → 비밀번호 변경 → 로그아웃 → 새 비밀번호로 로그인 → 원래 비밀번호로 변경 → 로그아웃이고, 로그인마다 운영 cookie 속성을 본다.
//   비밀번호를 바꾼 뒤 실패하면 그 자리에서 원래 비밀번호로 되돌리기를 한 번 시도하고, 되돌리지 못하면 '저장된 비밀번호와 다를 수
//   있음'을 남겨 VP-28 회전 복구로 넘긴다.
// - login mode(cron): 로그인 → session 읽기 → 로그아웃. 켜진 점검에서 Auth 닫힘은 건너뜀이 아니라 실패다.
// - 두 mode 모두 마지막 로그아웃 바로 앞에서 운영 기초 화면과 실시간 연결을 본다(ops-smoke.mjs). deploy mode에서는 비밀번호를
//   되돌린 뒤라 그 실패가 저장된 비밀번호를 어긋나게 하지 않는다. 실패해도 로그아웃까지 한 뒤 exit 1이다. 표는 열렸는데 닫힌
//   화면을 건너뛸지는 OPS_CLOSED_SURFACE(fail·skip, 없으면 fail)로 받는다.
// 메일 주소·비밀번호는 환경 변수(GitHub environment secret)로만 받고, 바꿀 비밀번호는 run 안에서 무작위로 만들어 GitHub mask에
// 건다. 출력은 단계 이름과 결과 분류(인증 실패·서버 오류·시간 초과·cookie 속성·Auth 닫힘)뿐이고 메일·비밀번호·cookie·응답
// 본문을 쓰지 않는다.
import { randomBytes } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CANONICAL_HOST } from './ingress-smoke.mjs';
import { opsOutputLines, opsSummaryLine, runOpsSmoke } from './ops-smoke.mjs';

export const AUTH_SMOKE_MODES = Object.freeze(['deploy', 'login']);
// 운영 BFF가 쓰는 cookie 이름(apps/web/src/config/auth-cookie.config.ts의 운영 이름).
export const AUTH_COOKIE_NAMES = Object.freeze(['__Host-auth-token', '__Host-auth-renewal-token']);
export const FAILURE_KINDS = Object.freeze({
  auth: '인증 실패',
  server: '서버 오류',
  timeout: '시간 초과',
  cookie: 'cookie 속성',
  closed: 'Auth 닫힘',
  config: '계정 secret 없음',
  'surface-closed': '화면 닫힘',
  'surface-read': '화면 읽기 실패',
  realtime: '실시간 연결 실패',
});
// Auth 닫힘: ingress가 BFF 경로(`/api` 아래)에 내는 '준비 중' JSON 503. 원본 표 ingress-responses.json의 api-coming-soon 행을
// 읽는다(그 표와 nginx 설정·ingress image smoke의 대조는 ingress-responses.test.mjs가 한다).
export const AUTH_CLOSED_RESPONSE = (() => {
  const table = JSON.parse(
    readFileSync(new URL('./ingress-responses.json', import.meta.url), 'utf8'),
  );
  const row = table.rows.find((item) => item.id === 'api-coming-soon');
  return Object.freeze({ status: row.status, bodyStatus: JSON.parse(row.body).status });
})();
export const AUTH_SMOKE_PATHS = Object.freeze({
  session: '/api/auth/session/resolve',
  login: '/api/auth/login',
  changePassword: '/api/auth/change-password',
  logout: '/api/auth/logout',
});
// workflow_dispatch 강제 실패: route가 없는 경로라 ingress가 닫힘 응답을 내고, login mode에서 'Auth 닫힘' 실패로 끝난다(merge 뒤
// 연속 실패 경보 증거, D-AEV4).
export const FORCED_FAILURE_PATH = '/api/auth/synthetic-check-forced-failure';
export const DEFAULT_TIMEOUT_MS = 15000;

class StepFailure extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind;
  }
}

export function randomPassword() {
  return randomBytes(24).toString('base64url');
}

export function parseSetCookie(line) {
  const [pair, ...attributes] = line.split(';');
  const separator = pair.indexOf('=');
  const name = (separator < 0 ? pair : pair.slice(0, separator)).trim();
  const value = separator < 0 ? '' : pair.slice(separator + 1).trim();
  const parsed = new Map();
  for (const attribute of attributes) {
    const [key, ...rest] = attribute.split('=');
    parsed.set(key.trim().toLowerCase(), rest.join('=').trim());
  }
  return { name, value, attributes: parsed };
}

// VL-28: 로그인 응답의 두 cookie는 `__Host-` 이름, Secure·HttpOnly·SameSite=Lax·Path=/·Domain 없음이다. 다른 auth cookie 이름도 받지
// 않는다(개발 이름이 운영에 나오면 실패).
export function cookieAttributeProblems(cookies) {
  const problems = [];
  for (const name of AUTH_COOKIE_NAMES) {
    const cookie = cookies.find((candidate) => candidate.name === name);
    if (!cookie?.value) {
      problems.push(`${name}: missing`);
      continue;
    }
    const { attributes } = cookie;
    if (!attributes.has('secure')) problems.push(`${name}: Secure`);
    if (!attributes.has('httponly')) problems.push(`${name}: HttpOnly`);
    if ((attributes.get('samesite') ?? '').toLowerCase() !== 'lax')
      problems.push(`${name}: SameSite`);
    if (attributes.get('path') !== '/') problems.push(`${name}: Path`);
    if (attributes.has('domain')) problems.push(`${name}: Domain`);
  }
  for (const cookie of cookies)
    if (/auth/iu.test(cookie.name) && !AUTH_COOKIE_NAMES.includes(cookie.name))
      problems.push(`${cookie.name}: not a production cookie name`);
  return problems;
}

const isTimeout = (error) => error?.name === 'TimeoutError' || error?.name === 'AbortError';

const post = (context, path, body = {}) => send(context, 'POST', path, body);

async function send(context, method, path, body) {
  const headers = { accept: 'application/json', 'sec-fetch-site': 'same-origin' };
  if (body) Object.assign(headers, { 'content-type': 'application/json', origin: context.origin });
  if (context.jar.size)
    headers.cookie = [...context.jar].map(([name, value]) => `${name}=${value}`).join('; ');
  let response;
  let json = null;
  try {
    response = await context.fetch(new URL(path, context.origin).href, {
      method,
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'manual',
      signal: AbortSignal.timeout(context.timeoutMs),
    });
    json = await response.json().catch((error) => {
      if (isTimeout(error)) throw error;
      return null;
    });
  } catch (error) {
    throw new StepFailure(isTimeout(error) ? 'timeout' : 'server');
  }
  const cookies = (response.headers.getSetCookie?.() ?? []).map(parseSetCookie);
  for (const cookie of cookies) {
    if (!cookie.value || cookie.attributes.get('max-age') === '0') context.jar.delete(cookie.name);
    else context.jar.set(cookie.name, cookie.value);
  }
  return { status: response.status, json, cookies };
}

// 4xx의 BFF 실패 응답(success false)은 인증 실패(잠금·throttle 포함), 그 밖은 서버 오류다.
const failureOf = ({ status, json }) =>
  status >= 400 && status < 500 && json?.success === false ? 'auth' : 'server';

const isClosed = ({ status, json }) =>
  status === AUTH_CLOSED_RESPONSE.status && json?.status === AUTH_CLOSED_RESPONSE.bodyStatus;

async function probe(context, path) {
  const response = await post(context, path);
  if (isClosed(response)) return 'closed';
  if (response.status === 200 && response.json?.status === 'unauthenticated') return 'open';
  throw new StepFailure('server');
}

async function login(context, password, { checkCookies = true } = {}) {
  context.jar.clear();
  const response = await post(context, AUTH_SMOKE_PATHS.login, {
    email: context.email,
    password,
    rememberMe: false,
  });
  if (response.status !== 200 || response.json?.success !== true)
    throw new StepFailure(failureOf(response));
  if (checkCookies && cookieAttributeProblems(response.cookies).length)
    throw new StepFailure('cookie');
}

async function readSession(context) {
  const response = await post(context, AUTH_SMOKE_PATHS.session);
  if (response.status === 200 && response.json?.status === 'authenticated') return;
  throw new StepFailure(
    response.status === 200 && response.json?.status === 'unauthenticated' ? 'auth' : 'server',
  );
}

async function changePassword(context, currentPassword, newPassword) {
  const response = await post(context, AUTH_SMOKE_PATHS.changePassword, {
    currentPassword,
    newPassword,
  });
  if (response.status !== 200 || response.json?.success !== true)
    throw new StepFailure(failureOf(response));
}

async function logout(context) {
  const response = await post(context, AUTH_SMOKE_PATHS.logout);
  if (response.status !== 200 || response.json?.success === false)
    throw new StepFailure(failureOf(response));
  if (AUTH_COOKIE_NAMES.some((name) => context.jar.has(name))) throw new StepFailure('cookie');
}

// 비밀번호를 바꾼 뒤 실패: 새 비밀번호로 로그인해 원래 비밀번호로 한 번 되돌린다. 새 비밀번호가 맞지 않으면(바뀌지 않았거나 이미
// 되돌아감) 원래 비밀번호로 로그인되는지 본다. 어느 쪽도 아니면 저장된 비밀번호와 다를 수 있다.
async function restorePassword(context, original, changed) {
  const attempt = { ...context, jar: new Map() };
  try {
    await login(attempt, changed, { checkCookies: false });
    await changePassword(attempt, changed, original);
    await logout(attempt).catch(() => {});
    return true;
  } catch {
    try {
      await login(attempt, original, { checkCookies: false });
      await logout(attempt).catch(() => {});
      return true;
    } catch {
      return false;
    }
  }
}

// 운영 화면 단계가 쓰는 요청. 로그인 없는 읽기는 빈 cookie jar로 보내 로그인 상태가 섞이지 않게 한다.
const surfaceRequest =
  (context) =>
  async ({ method, path, signedIn, timeoutMs }) => {
    const jar = signedIn ? context.jar : new Map();
    const response = await send(
      { ...context, jar, timeoutMs },
      method,
      path,
      method === 'POST' ? {} : undefined,
    );
    return { status: response.status, json: response.json, closed: isClosed(response) };
  };

export async function runAuthSmoke({
  mode,
  origin = `https://${CANONICAL_HOST}`,
  email,
  password,
  fetch = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  newPassword = randomPassword,
  forceFailure = false,
  checkSurfaces = null,
}) {
  if (!AUTH_SMOKE_MODES.includes(mode)) throw new Error(`unknown auth smoke mode: ${mode}`);
  const context = { origin, email, fetch, timeoutMs, jar: new Map() };
  const steps = [];
  let current = 'session-probe';
  let changedPassword = null;
  let surfaces = null;
  const step = async (name, action) => {
    current = name;
    await action();
    steps.push({ name, result: 'ok' });
  };
  try {
    const state = await probe(
      context,
      forceFailure ? FORCED_FAILURE_PATH : AUTH_SMOKE_PATHS.session,
    );
    if (state === 'closed') {
      if (mode === 'login') throw new StepFailure('closed');
      steps.push({ name: current, result: 'skipped' });
      return { mode, outcome: 'skipped', steps, failure: null, passwordMayDiffer: false, surfaces };
    }
    steps.push({ name: current, result: 'ok' });
    // Auth가 열렸으면 계정 secret이 있어야 한다(Owner가 열기 전에 넣는다). 닫혀 있으면 secret 없이도 건너뛴다.
    current = 'credentials';
    if (!email || !password) throw new StepFailure('config');
    await step('login', () => login(context, password));
    await step('session', () => readSession(context));
    if (mode === 'deploy') {
      const next = newPassword();
      // 요청이 시간 초과로 끝나도 서버에서는 바뀌었을 수 있으므로 보내기 전에 표시한다.
      changedPassword = next;
      await step('change-password', () => changePassword(context, password, next));
      await step('logout', () => logout(context));
      await step('login-new-password', () => login(context, next));
      await step('change-password-back', () => changePassword(context, next, password));
      changedPassword = null;
    }
    if (checkSurfaces) surfaces = await checkSurfaces({ origin, request: surfaceRequest(context) });
    await step(mode === 'deploy' ? 'logout-after-restore' : 'logout', () => logout(context));
    return { mode, outcome: 'passed', steps, failure: null, passwordMayDiffer: false, surfaces };
  } catch (error) {
    if (!(error instanceof StepFailure)) throw error;
    steps.push({ name: current, result: `failed:${error.kind}` });
    const passwordMayDiffer =
      changedPassword !== null && !(await restorePassword(context, password, changedPassword));
    return {
      mode,
      outcome: 'failed',
      steps,
      failure: { step: current, kind: error.kind },
      passwordMayDiffer,
      surfaces,
    };
  }
}

// run의 실패 분류: Auth 흐름이 먼저고, Auth가 통과했으면 운영 화면이다.
export const runFailure = ({ failure, surfaces }) => failure ?? surfaces?.failure ?? null;

// 표준 출력 줄: 단계와 분류만.
export function outputLines(result) {
  const lines = result.steps.map(
    ({ name, result: outcome }) => `auth-smoke step=${name} result=${outcome}`,
  );
  const tail = [`auth-smoke mode=${result.mode} outcome=${result.outcome}`];
  if (result.failure) tail.push(`kind=${result.failure.kind}`);
  if (result.passwordMayDiffer) tail.push('password=may-differ');
  return [...lines, tail.join(' ')];
}

// run 요약 한 줄. Auth 열기 gate는 Web CD 요약의 '통과'다(건너뜀은 통과가 아님, D-AEV3).
export function summaryLine(result, label) {
  if (result.outcome === 'passed') return `- ${label}: 통과`;
  if (result.outcome === 'skipped') return `- ${label}: 건너뜀(Auth 닫힘)`;
  const { step, kind } = result.failure;
  const restore = result.passwordMayDiffer
    ? ' — 저장된 비밀번호와 다를 수 있음(VP-28 회전 복구)'
    : '';
  return `- ${label}: 실패(${step} ${FAILURE_KINDS[kind]})${restore}`;
}

const isDirectExecution = () =>
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution()) {
  const option = (name) =>
    process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
  const mode = option('mode') ?? 'deploy';
  const label = option('label') ?? `Auth smoke(${mode})`;
  // 비어 있으면 Auth가 닫혔을 때만 통과(건너뜀)하고 열렸으면 config 실패다.
  const email = process.env.AUTH_SMOKE_EMAIL ?? '';
  const password = process.env.AUTH_SMOKE_PASSWORD ?? '';
  const closedSurface = process.env.OPS_CLOSED_SURFACE || 'fail';
  const masked = () => {
    const value = randomPassword();
    if (process.env.GITHUB_ACTIONS === 'true') console.log(`::add-mask::${value}`);
    return value;
  };
  const result = await runAuthSmoke({
    mode,
    origin: option('origin') ?? `https://${CANONICAL_HOST}`,
    email,
    password,
    newPassword: masked,
    forceFailure: process.argv.includes('--force-failure'),
    checkSurfaces: (options) => runOpsSmoke({ ...options, closedSurface }),
  });
  const { surfaces } = result;
  for (const line of [...outputLines(result), ...opsOutputLines(surfaces)]) console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `${summaryLine(result, label)}\n${opsSummaryLine(surfaces, label, FAILURE_KINDS)}\n`,
    );
  const failed = runFailure(result);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `outcome=${result.outcome}\nkind=${failed?.kind ?? ''}\n`,
    );
  process.exitCode = failed ? 1 : 0;
}
