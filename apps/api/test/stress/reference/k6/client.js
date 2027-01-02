// 참조 환경의 Web BFF를 사람처럼 부르는 client. 브라우저와 같은 cookie·Origin만 쓰고, 주소를 속이는 header와 API 직접 호출은 없다.
// 실행 값은 run-stage.mjs가 환경 변수로 준다. 주소·비밀번호·code·token을 console이나 tag에 쓰지 않는다.
import http from 'k6/http';
import exec from 'k6/execution';
import { randomSeed, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

import {
  ACCOUNT_POOL_SIZE,
  LOAD_ADDRESS_COUNT,
  resendWhenBusy,
  waitBeforeUsingCode,
} from '../stages.js';

const SITE = 'dormduri.com';
export const ORIGIN = `https://${SITE}`;
export const SOCKET_URL = `wss://${SITE}/socket.io/?EIO=4&transport=websocket`;
const ACCESS_COOKIE = '__Host-auth-token';
const HASH_CAPACITY_CODE = 'AUTH_PASSWORD_HASH_CAPACITY_UNAVAILABLE';

export const run = Object.freeze({
  id: required('LOAD_TEST_RUN_ID'),
  referenceAddress: required('LOAD_TEST_REFERENCE_ADDRESS'),
  readerToken: required('LOAD_TEST_READER_TOKEN'),
  serial: Number(required('LOAD_TEST_SERIAL')),
  accountSerial: Number(required('LOAD_TEST_ACCOUNT_SERIAL')),
  users: Number(required('LOAD_TEST_USERS')),
  members: Number(__ENV.LOAD_TEST_MEMBERS || 0),
  seconds: Number(required('LOAD_TEST_SECONDS')),
  profile: __ENV.LOAD_TEST_PROFILE,
  // 배선 확인만 짧은 시간과 적은 계정으로 돈다. 판정하는 단계는 1과 전체 계정이다.
  scale: Number(__ENV.LOAD_TEST_SCALE || 1),
  accounts: Number(__ENV.LOAD_TEST_ACCOUNTS || ACCOUNT_POOL_SIZE),
});

// 쉬는 시간의 난수를 단계 번호로 정해, stage.json의 serial만 있으면 같은 값을 다시 낼 수 있게 한다.
randomSeed(run.serial * 10_000 + __VU);

// 요청 하나에 한 줄: 걸린 시간과 작업 이름, 결과. measure.mjs가 이 줄과 요청이 아닌 사건(outcome)만 읽는다.
const operationTime = new Trend('operation_ms', true);
const events = new Counter('outcome');
const codeWait = new Trend('code_wait_ms', true);
const loginWait = new Trend('login_wait_ms', true);
const reader = `http://${run.referenceAddress}:8026`;

function required(name) {
  const value = __ENV[name];
  if (!value) throw new Error(`${name} is required; start this script with run-stage.mjs`);
  return value;
}

/** 모든 script의 options에 드는 값. 이름을 운영과 같게 두고 참조 host로만 보낸다. */
export const commonOptions = {
  hosts: { [SITE]: run.referenceAddress, [`www.${SITE}`]: run.referenceAddress },
  discardResponseBodies: false,
  noConnectionReuse: false,
  systemTags: ['status', 'name', 'scenario', 'error_code'],
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  userAgent: 'dormduri-load-test',
};

/** 첫 로그인 요청에서 로그인에 성공할 때까지. 막혀서 기다린 시간이 든다. */
export const recordLoginWait = (milliseconds) => loginWait.add(milliseconds);
export const record = (operation, outcome) => events.add(1, { operation, outcome });

/** 이 가상 사용자가 지금부터 보내는 요청에 구간 이름을 붙인다. */
export const setPhase = (phase) => {
  exec.vu.metrics.tags.phase = phase;
};

/** 지금 가상 사용자가 쓰는 주소의 차례(0~127). k6는 --local-ips를 가상 사용자 번호 차례로 나누고, 주소 하나를 받은 단계는 모두 그 주소다. */
export const addressSlot = () =>
  __ENV.LOAD_TEST_ADDRESS_INDEX
    ? Number(__ENV.LOAD_TEST_ADDRESS_INDEX)
    : (exec.vu.idInTest - 1) % LOAD_ADDRESS_COUNT;

function outcomeOf(response) {
  if (response.status === 0) return 'timeout';
  const body = response.headers['Content-Type']?.includes('json') ? safeJson(response) : null;
  // hash 자리를 2초 안에 얻지 못한 거절. 다른 5xx와 나눠 센다.
  if (body?.code === HASH_CAPACITY_CODE) return 'refused';
  if (response.status === 429) return 'limited';
  if (response.status >= 500) return 'error';
  if (response.status >= 400 || body?.success === false) return 'rejected';
  // 방문 신호를 세지 못했거나 API의 답이 늦어도 Web은 200으로 답한다.
  if (body?.settled === false) return 'error';
  return 'ok';
}

const safeJson = (response) => {
  try {
    return response.json();
  } catch {
    return null;
  }
};

const requestOf = (method, path, operation, body, headers) => [
  method,
  `${ORIGIN}${path}`,
  body && JSON.stringify(body),
  {
    headers: {
      Origin: ORIGIN,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    tags: { name: operation },
    timeout: '20s',
    redirects: 0,
  },
];

function recorded(response, path, operation) {
  const outcome = outcomeOf(response);
  operationTime.add(response.timings.duration, {
    operation,
    outcome,
    path,
    slot: String(addressSlot()),
  });
  return { status: response.status, outcome, body: safeJson(response), headers: response.headers };
}
/** 요청 하나. operation은 결과를 묶는 이름이고, 준비 요청에는 'prepare-…'를 줘 결과에서 뺀다. */
export const call = (method, path, operation, body = null, headers = {}) =>
  recorded(http.request(...requestOf(method, path, operation, body, headers)), path, operation);
/** 같은 요청이지만 기다리는 동안 연결의 글에 답할 수 있다. 연결을 쥔 회원(members.js)이 쓴다. */
export const ask = async (method, path, operation, body = null) =>
  recorded(
    await http.asyncRequest(...requestOf(method, path, operation, body, {})),
    path.split('?')[0],
    operation,
  );
export const post = (path, operation, body, headers) =>
  call('POST', path, operation, body, headers);
export const get = (path, operation) => call('GET', path, operation);

/** 회차에서 하나뿐인 숫자 일곱 자리: 실행 번호 둘 + 나머지 다섯. 닉네임 여덟 자 안에 든다. */
export function memberKey(serial, index) {
  if (index >= 100_000 || serial >= 100) throw new Error('member key is out of range');
  return `${String(serial).padStart(2, '0')}${String(index).padStart(5, '0')}`;
}
export const member = (key) => ({
  email: `lt${run.id}-${key}@kangwon.ac.kr`,
  password: `Lt.${run.id}.${key}`,
  nickname: `q${key}`,
});
/** 미리 만들어 둔 계정(accounts 단계). */
export const poolMember = (index) => member(memberKey(run.accountSerial, index % run.accounts));

function readerCall(path, body) {
  return http.post(`${reader}${path}`, JSON.stringify(body), {
    headers: { Authorization: `Bearer ${run.readerToken}`, 'Content-Type': 'application/json' },
    tags: { name: 'mail-reader' },
    timeout: '10s',
    responseCallback: http.expectedStatuses(200, 404),
  });
}

/**
 * 준비 요청의 code 보내기. 같은 주소에서 여럿이 겹치면 API가 저장하지 못하고 503을 낼 수 있어(이슈 #1385) 다시 보낸다. 503 뒤의
 * 429는 앞 요청이 사실은 저장된 것이므로 그 메일을 기다린다. 섞음의 code 요청은 다시 보내지 않고 실패로 센다.
 */
function prepareCode(path, email, operation) {
  let failed = false;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { status, outcome } = post(path, operation, { email });
    if (outcome === 'ok') return true;
    if (failed && status === 429) {
      record('stored-before-limit', 'ok');
      return true;
    }
    if (status !== 503) return false;
    failed = true;
    sleep(1 + Math.random());
  }
  return false;
}

/** code를 요청하고 메일 서버에 닿을 때까지 기다린다. 기다린 시간은 메일이 받아진 시각으로 센다. */
export function requestCode(path, email, operation) {
  const last = readerCall('/v1/codes/read', { address: email });
  const after = last.status === 200 ? last.json('sequence') : 0;
  const startedAt = Date.now();
  const sent = operation.startsWith('prepare-')
    ? prepareCode(path, email, operation)
    : post(path, operation, { email }).outcome === 'ok';
  if (!sent) return null;
  while (Date.now() - startedAt < 300_000) {
    sleep(1 + Math.random());
    const found = readerCall('/v1/codes/read', { address: email, after });
    if (found.status === 200) {
      codeWait.add(Math.max(0, Date.parse(found.json('receivedAt')) - startedAt));
      sleep(waitBeforeUsingCode(operation, Math.random()));
      return found.json('code');
    }
  }
  record('mail-arrival', 'timeout');
  return null;
}

function acceptedLegalVersions(operation) {
  const { body, outcome } = get('/api/legal/documents/active-bundle', operation);
  return outcome === 'ok' ? legalAcceptances(body) : null;
}
const legalAcceptances = (bundle) => ({
  termsVersionId: bundle.termsOfService?.id,
  personalDataConsentVersionId: bundle.personalDataCollectionUseConsent?.id,
  ageNoticeVersionId: bundle.age14OrAboveNotice?.id,
  privacyPolicyVersionIdShown: bundle.privacyPolicy?.id,
});

/** 확인한 주소로 가입한다. 가입 grant는 확인 응답이 준 cookie에 있다. */
export function signUp(person, operation, legalOperation = operation) {
  const legalAcceptances = acceptedLegalVersions(legalOperation);
  if (!legalAcceptances) return { outcome: 'error' };
  return post('/api/auth/signup', operation, {
    ...person,
    gender: 'M',
    campus: 'CHUNCHEON',
    collegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
    birthYear: 2002,
    legalAcceptances,
  });
}

export const logIn = ({ email, password }, operation, headers) =>
  post('/api/auth/login', operation, { email, password, rememberMe: false }, headers);
export const wrongPassword = (person) => ({ ...person, password: `${person.password}x` });

/**
 * 화면을 연 browser가 보내는 방문 신호 하나. 어디서 왔는지 모르는 방문으로 보내, 모두 같은 합계 행을 고친다. 반복마다 cookie가 비므로
 * 반복 하나가 새 방문자다.
 */
export const sendEntrySignal = (action, entryPage = 'LOGIN') =>
  post('/api/entry', 'entry-signal', {
    action,
    entryPage,
    channel: 'UNKNOWN',
    linkId: null,
    reopened: false,
  });

/** access cookie만 버린다. 다음 session/resolve가 renewal cookie로 session을 갱신한다. */
export const dropAccessCookie = () => http.cookieJar().delete(ORIGIN, ACCESS_COOKIE);

/** 준비 요청으로 계정을 만든다. 결과에서 빼도록 이름을 따로 붙인다. */
export function createMember(person) {
  const code = requestCode('/api/auth/send-signup-code', person.email, 'prepare-send-code');
  if (!code) return false;
  if (
    post('/api/auth/verify-email-code', 'prepare-check-code', { email: person.email, code })
      .outcome !== 'ok'
  )
    return false;
  return (
    resendWhenBusy(
      () => signUp(person, 'prepare-signup', 'prepare-legal'),
      () => sleep(1 + Math.random()),
    ).outcome === 'ok'
  );
}
