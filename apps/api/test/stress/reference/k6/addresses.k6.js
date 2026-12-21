// 주소 단위 로그인 제한(#1296)과 한 주소를 함께 쓰는 경우. 제한 값은 바꾸지 않고, 막힌 뒤의 응답과 다른 주소의 정상 로그인을 함께 본다.
import exec from 'k6/execution';
import { sleep } from 'k6';

import { addressSlot, commonOptions, get, logIn, poolMember, record, run } from './client.js';
import { journey, spreadStart } from './journey.js';

export const options = {
  ...commonOptions,
  scenarios: {
    [run.profile]: {
      executor: 'per-vu-iterations',
      vus: run.users,
      iterations: 1,
      maxDuration: `${run.seconds + 30}s`,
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
  const slot = addressSlot();
  const startedAt = Date.now();
  if (slot === 0) return fillShortWindow(startedAt);
  if (slot === 1) return fillLongWindow(startedAt);
  if (slot === 2) return keepLoggingIn(startedAt);
  spreadStart(run.users);
  while (elapsed(startedAt) < run.seconds - 60) journey();
  return undefined;
}

/** 60초 안에 31번. 31번째가 막히고, 이어 주소를 속이는 header를 붙여도 계속 막혀야 한다. */
function fillShortWindow(startedAt) {
  const person = poolMember(0);
  for (let index = 0; index < 31; index += 1) {
    sleepUntil(startedAt, index);
    attempt(person, index === 30 ? 'limit-short-last' : 'limit-short');
  }
  // 주소 2를 적은 35번을 API가 믿으면 주소 2의 한도(60초 30번)가 다 쓰여 정상 로그인이 막힌다.
  for (let index = 0; index < 40; index += 1) {
    const forged = index < 5 ? `203.0.113.${index + 1}` : __ENV.LOAD_TEST_WITNESS_ADDRESS;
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

/** 한 주소에서 여러 명이 한꺼번에 로그인한다. 막히면 알려 준 시간만큼 기다려 다시 한다. */
export function shared() {
  const person = poolMember(100 + exec.vu.idInTest);
  const startedAt = Date.now();
  get('/login', 'login-page');
  sleep(Math.random() * 5);
  while (elapsed(startedAt) < run.seconds) {
    const result = attempt(person, 'shared-login');
    if (result.outcome === 'ok')
      return record('shared-signed-in', elapsed(startedAt) > 60 ? 'late' : 'ok');
    sleep(Math.min(120, retryAfter(result) || 5));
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
