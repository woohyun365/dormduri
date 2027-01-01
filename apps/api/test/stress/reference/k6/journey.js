// 정상 섞음 한 반복. 화면을 연 방문 신호 → 가입 code 요청 → 확인 → 가입 → 로그인 → session 갱신 → 계정 화면과 기기 목록. 여러 script가 함께 쓴다.
import exec from 'k6/execution';
import http from 'k6/http';
import { sleep } from 'k6';

import {
  CODE_CHECK_GAP_SECONDS,
  JOURNEY_SECONDS,
  JOURNEY_SIGNALS,
  loginFailurePlan,
} from '../stages.js';
import {
  ORIGIN,
  dropAccessCookie,
  get,
  logIn,
  member,
  memberKey,
  poolMember,
  post,
  requestCode,
  run,
  sendEntrySignal,
  signUp,
  wrongPassword,
} from './client.js';

const [visited, signupOpened, emailVerified] = JOURNEY_SIGNALS;
const pause = () => sleep(3 + Math.random() * 7);
let lastCodeCheck = 0;
let signedIn = null;

/** 가상 사용자들이 한꺼번에 시작하지 않게 첫 반복을 한 반복 길이에 고르게 흩는다. */
export function spreadStart(users) {
  if (exec.vu.iterationInScenario === 0)
    sleep((((exec.vu.idInTest - 1) % users) / users) * JOURNEY_SECONDS);
}

/** code 확인을 앞 확인에서 61초가 지난 뒤에만 보낸다. 주소 하나의 확인이 60초에 가상 사용자 수를 넘지 않는다. */
function checkCode(email, code, operation) {
  const wait = lastCodeCheck + CODE_CHECK_GAP_SECONDS * 1_000 - Date.now();
  if (wait > 0) sleep(wait / 1_000);
  lastCodeCheck = Date.now();
  return post('/api/auth/verify-email-code', operation, { email, code });
}

function finish(startedAt) {
  const left = JOURNEY_SECONDS * 1_000 - (Date.now() - startedAt);
  if (left > 0) sleep(left / 1_000);
}

function readAccount() {
  get('/account', 'account-page');
  get('/api/auth/sessions', 'sessions');
}

export function journey() {
  const startedAt = Date.now();
  const plan = loginFailurePlan(exec.vu.idInTest, exec.vu.iterationInScenario);
  const person = member(memberKey(run.serial, exec.scenario.iterationInTest));
  walk(person, plan);
  finish(startedAt);
}

function walk(person, plan) {
  // 신호는 열린 화면이 보낸다.
  if (get('/login', 'login-page').outcome === 'ok') {
    sendEntrySignal(visited);
    sendEntrySignal(signupOpened);
  }
  const code = requestCode('/api/auth/send-signup-code', person.email, 'send-code');
  if (!code) return;
  pause();
  if (checkCode(person.email, code, 'check-code').outcome !== 'ok') return;
  sendEntrySignal(emailVerified);
  pause();
  if (signUp(person, 'signup', 'legal-bundle').outcome !== 'ok') return;
  pause();
  if (plan.wrongFirst) logIn(wrongPassword(person), 'login-wrong');
  if (logIn(person, 'login').outcome !== 'ok') return;
  pause();
  dropAccessCookie();
  post('/api/auth/session/resolve', 'renew');
  readAccount();
  if (plan.lockLast)
    for (let attempt = 0; attempt < 5; attempt += 1) logIn(wrongPassword(person), 'login-lock');
}

/** 기준 5의 비교 구간. 처음에 한 번 로그인한 뒤에는 비밀번호 hash를 부르지 않는 인증 요청만 같은 속도로 보낸다. */
export function journeyWithoutHash() {
  const startedAt = Date.now();
  // 정상 섞음과 같은 수의 방문 신호를 로그인하기 전의 빈 cookie로 보낸다.
  for (const action of JOURNEY_SIGNALS) sendEntrySignal(action);
  if (!signedIn) {
    if (logIn(poolMember(exec.vu.idInTest - 1), 'prepare-login').outcome !== 'ok')
      return finish(startedAt);
  } else {
    // k6가 반복마다 cookie를 비우므로 앞 반복이 남긴 것을 다시 넣는다.
    for (const [name, [value]] of Object.entries(signedIn))
      http.cookieJar().set(ORIGIN, name, value, { secure: true, path: '/' });
  }
  const { email } = member(memberKey(run.serial, exec.scenario.iterationInTest));
  get('/login', 'login-page');
  const code = requestCode('/api/auth/send-signup-code', email, 'send-code');
  if (code) {
    pause();
    checkCode(email, code, 'check-code');
  }
  pause();
  dropAccessCookie();
  post('/api/auth/session/resolve', 'renew');
  readAccount();
  signedIn = http.cookieJar().cookiesForURL(ORIGIN);
  return finish(startedAt);
}
