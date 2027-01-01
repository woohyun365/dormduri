// 주소 단위 로그인 제한(#1296)과 한 주소를 함께 쓰는 경우. 제한 값은 바꾸지 않고, 막힌 뒤의 응답과 다른 주소의 정상 로그인을 함께 본다.
import exec from 'k6/execution';
import { sleep } from 'k6';

import {
  addressSlot,
  commonOptions,
  get,
  logIn,
  poolMember,
  record,
  recordLoginWait,
  run,
  sendEntrySignal,
} from './client.js';
import { journey, spreadStart } from './journey.js';

// 정상 섞음은 반복마다 새 계정과 빈 cookie로 시작해야 하므로 제한 시험은 단계 내내 반복을 이어 간다.
const EXECUTORS = {
  limits: { executor: 'constant-vus', duration: `${run.seconds}s`, gracefulStop: '30s' },
  once: { executor: 'per-vu-iterations', iterations: 1, maxDuration: `${run.seconds + 30}s` },
};
export const options = {
  ...commonOptions,
  scenarios: {
    [run.profile]: {
      ...(EXECUTORS[run.profile] ?? EXECUTORS.once),
      vus: run.users,
      exec: run.profile,
    },
  },
};

const elapsed = (from) => (Date.now() - from) / 1_000;
function sleepUntil(from, second) {
  const left = second - elapsed(from);
  if (left > 0) sleep(left);
}
const retryAfter = ({ headers }) => Number(headers['Retry-After']) || 0;
function attempt(person, operation, headers) {
  const result = logIn(person, operation, headers);
  if (result.outcome === 'limited')
    record(`${operation}-retry-after`, retryAfter(result) > 0 ? 'ok' : 'error');
  return result;
}

/** 주소 0은 짧은 창, 주소 1은 긴 창을 채우고, 주소 2는 정상 로그인을 이어 간다. 나머지는 정상 섞음이다. */
export function limits() {
  const role = [fillShortWindow, fillLongWindow, keepLoggingIn][addressSlot()];
  if (!role) {
    spreadStart(run.users);
    return journey();
  }
  // 제한을 보는 세 주소는 첫 반복에 할 일을 다 하고 쉰다.
  return exec.vu.iterationInScenario === 0 ? role(Date.now()) : sleep(10);
}

/**
 * 60초 안에 31번. 31번째가 막히고, 이어 주소를 속이는 header를 붙여도 계속 막혀야 한다. 합계를 60번으로 맞춰 모든 429가 로그인
 * 제한에서 나오게 한다. 61번째부터는 API의 공통 한도(60초 60번)가 먼저 막고 로그인 제한 counter에 들지 않는다.
 */
function fillShortWindow(startedAt) {
  const person = poolMember(0);
  for (let index = 0; index < 31; index += 1) {
    sleepUntil(startedAt, index);
    attempt(person, index === 30 ? 'limit-short-last' : 'limit-short');
  }
  // 주소 2를 적은 26번을 API가 믿으면 주소 2가 스스로 보낸 10번과 더해져 한도(60초 30번)를 넘고 정상 로그인이 막힌다.
  for (let index = 0; index < 29; index += 1) {
    const forged = index < 3 ? `203.0.113.${index + 1}` : __ENV.LOAD_TEST_WITNESS_ADDRESS;
    attempt(person, 'limit-forged', { 'X-Forwarded-For': forged });
  }
}

/** 600초 안에 121번. 60초에 14번이라 짧은 창에는 걸리지 않는다. */
function fillLongWindow(startedAt) {
  const person = poolMember(1);
  for (let index = 0; index < 121; index += 1) {
    sleepUntil(startedAt, index * 4.5 * run.scale);
    attempt(person, index === 120 ? 'limit-long-last' : 'limit-long');
  }
}

function keepLoggingIn(startedAt) {
  while (elapsed(startedAt) < run.seconds - 10) {
    logIn(poolMember(2), 'limit-witness');
    sleep(6);
  }
}

/** 한 주소에서 여러 명이 5초 안에 들어와 로그인한다. 화면이나 로그인이 막히면 알려 준 시간(없으면 5초)만큼 기다려 다시 한다. */
export function shared() {
  const person = poolMember(100 + exec.vu.idInTest);
  sleep(Math.random() * 5);
  const startedAt = Date.now();
  let opened = false;
  let blocked = false;
  let signalMs = 0;
  while (elapsed(startedAt) < run.seconds - 10) {
    const result = opened
      ? attempt(person, 'shared-login')
      : // ingress는 한 주소가 한꺼번에 여는 화면 수도 제한한다.
        get('/login', 'shared-page');
    if (result.outcome === 'ok' && opened) {
      recordLoginWait(Date.now() - startedAt - signalMs);
      return record('shared-signed-in', blocked ? 'blocked' : 'ok');
    }
    if (result.outcome === 'ok') {
      opened = true;
      // browser는 신호의 답을 기다리지 않으므로 그 시간은 로그인까지 기다린 시간에서 뺀다.
      const sentAt = Date.now();
      sendEntrySignal('visited');
      signalMs = Date.now() - sentAt;
    } else {
      blocked = true;
      sleep(Math.min(run.seconds - 10 - elapsed(startedAt), retryAfter(result) || 5));
    }
  }
  return record('shared-signed-in', 'error');
}

/** 60초 동안 한 주소에서 로그인을 이어 보낸다. 그동안 실행기가 API를 재시작한다. 통과한 수를 한도 30과 견준다. */
export function restart() {
  const startedAt = Date.now();
  for (let index = 0; elapsed(startedAt) < 60; index += 1) {
    logIn(poolMember(200 + (index % 20)), 'restart-login');
    sleep(0.3);
  }
}
