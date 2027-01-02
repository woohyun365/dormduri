// 비밀번호 CPU 시나리오. H1~H9는 apps/api/test/stress/http/k6/auth-password-burst.k6.js의 초당 요청 수·길이·작업 비율을 BFF 길로
// 다시 만든 것이고, 대입·없는 email·몰림은 여기서 처음 만든다. 계정은 accounts 단계가 만든 것과 반복 안에서 새로 만든 것을 쓴다.
import exec from 'k6/execution';
import { sleep } from 'k6';

import {
  ATTACK_ACCOUNTS,
  DISTRIBUTED_FAILURES,
  FAILURE_FROM,
  LOAD_ADDRESS_COUNT,
  burstAccount,
  distributedFailureAccount,
  wrongPasswordTurn,
} from '../stages.js';
import {
  addressSlot,
  commonOptions,
  createMember,
  logIn,
  member,
  memberKey,
  poolMember,
  post,
  record,
  requestCode,
  run,
  setPhase,
  signUp,
  wrongPassword,
} from './client.js';
import { readsWhileBusy } from './public-reads.js';

const attemptNumber = Number(__ENV.LOAD_TEST_ATTEMPT);
const at = (value) => `${Math.round(value * run.scale)}s`;
const seconds = (value) => `${Math.max(5, Math.round(value * run.scale))}s`;

const ATTACK_ADDRESSES = 64;
const GUESSES_PER_ADDRESS = 119;
const BASELINE_SECONDS = 120;
const ATTACK_SECONDS = 300;
/** 정상 로그인 하나의 간격. 처음에는 이 간격에 고르게 흩어, 한꺼번에 시작한 로그인이 기준 구간의 값을 부풀리지 않게 한다. */
const NORMAL_LOGIN_SECONDS = 15;
const BURST_PER_SECOND = 5;
const BURST_SEND_SECONDS = 180;
const BURST_PREPARE_SECONDS = 300;

const arrival = (rate, duration, { start = 0, traffic = 'mix' } = {}) => ({
  executor: 'constant-arrival-rate',
  rate,
  timeUnit: '1s',
  duration: seconds(duration),
  startTime: at(start),
  // 주소를 고르게 쓰도록 주소 수만큼 미리 띄운다.
  preAllocatedVUs: LOAD_ADDRESS_COUNT,
  maxVUs: LOAD_ADDRESS_COUNT * 3,
  gracefulStop: '30s',
  exec: traffic,
});
const steady = (vus, duration, traffic) => ({
  executor: 'constant-vus',
  vus,
  duration: seconds(duration),
  gracefulStop: '20s',
  exec: traffic,
});
const GUESSING = {
  addresses: steady(LOAD_ADDRESS_COUNT, BASELINE_SECONDS + ATTACK_SECONDS, 'guessing'),
};

const PROFILES = {
  h1: { h1: arrival(1, 600) },
  h2: { h2: arrival(2, 600) },
  h3: { h3: arrival(5, 600), h3_reads: steady(5, 600, 'reads') },
  h4: { h4: arrival(10, 300) },
  h5: {
    h5: {
      executor: 'ramping-arrival-rate',
      startRate: 20,
      timeUnit: '1s',
      stages: [
        { target: 20, duration: seconds(30) },
        { target: 2, duration: '1s' },
        { target: 2, duration: seconds(300) },
      ],
      preAllocatedVUs: LOAD_ADDRESS_COUNT,
      maxVUs: LOAD_ADDRESS_COUNT * 3,
      gracefulStop: '30s',
      exec: 'mix',
    },
  },
  h6: { h6: arrival(3, 300) },
  h7: { h7_2: arrival(2, 290), h7_5: arrival(5, 290, { start: 300 }) },
  h9: {
    h9_same: steady(1, 120, 'sameActor'),
    h9_distributed: arrival(DISTRIBUTED_FAILURES.perSecond, DISTRIBUTED_FAILURES.seconds, {
      traffic: 'distributedFailures',
    }),
  },
  attack: GUESSING,
  'unknown-email': GUESSING,
  burst: {
    burst: {
      executor: 'per-vu-iterations',
      vus: run.users,
      iterations: 1,
      maxDuration: '20m',
      exec: 'burst',
    },
  },
};
if (!PROFILES[run.profile]) throw new Error('LOAD_TEST_PROFILE is not a capacity profile');
export const options = { ...commonOptions, scenarios: PROFILES[run.profile] };

export function setup() {
  return { startedAt: Date.now() };
}

function operationFor(iteration) {
  if (run.profile === 'h6') return iteration % 3 === 0 ? 'signup' : 'login';
  if (run.profile === 'h7') return 'login';
  const place = iteration % 200;
  if (place < 160) return 'login';
  if (wrongPasswordTurn(iteration) !== null) return 'login-wrong';
  if (place < 196) return 'signup';
  if (place < 199) return 'reset-password';
  return 'change-password';
}

export function mix() {
  const iteration = exec.scenario.iterationInTest;
  const operation = operationFor(iteration);
  if (operation === 'login') return logIn(poolMember(iteration % FAILURE_FROM), operation);
  if (operation === 'login-wrong')
    return logIn(
      wrongPassword(poolMember(FAILURE_FROM + (wrongPasswordTurn(iteration) % FAILURE_FROM))),
      operation,
    );
  // 한 번만 쓰는 grant는 반복 안에서 새 계정으로 만든다. 준비 요청은 결과에서 뺀다.
  const person = member(memberKey(run.serial, iteration));
  if (operation === 'signup') return prepareSignup(person) && finishSignup(person);
  if (!createMember(person)) return null;
  if (operation === 'reset-password') return prepareReset(person) && resetPassword(person);
  return logIn(person, 'prepare-login').outcome === 'ok' && changePassword(person);
}
export const reads = readsWhileBusy;

const passed = (path, body) => post(path, 'prepare-check-code', body).outcome === 'ok';
function prepareSignup({ email }) {
  const code = requestCode('/api/auth/send-signup-code', email, 'prepare-send-code');
  return Boolean(code) && passed('/api/auth/verify-email-code', { email, code });
}
function prepareReset({ email }) {
  const code = requestCode('/api/auth/send-reset-code', email, 'prepare-send-code');
  return Boolean(code) && passed('/api/auth/verify-reset-code', { email, code });
}
const finishSignup = (person) => signUp(person, 'signup', 'prepare-legal');
const nextPassword = ({ password }) => `${password}.next`;
const resetPassword = (person) =>
  post('/api/auth/reset-password', 'reset-password', { newPassword: nextPassword(person) });
const changePassword = (person) =>
  post('/api/auth/change-password', 'change-password', {
    currentPassword: person.password,
    newPassword: nextPassword(person),
  });

/** H9의 한 사람 몫. 같은 주소에서 같은 계정을 계속 틀린다. 잠금과 주소 제한이 먼저 막아야 한다. */
export function sameActor() {
  logIn(wrongPassword(poolMember(FAILURE_FROM)), 'abuse-same');
  sleep(0.4);
}
export function distributedFailures() {
  const person = poolMember(distributedFailureAccount(exec.scenario.iterationInTest));
  logIn(wrongPassword(person), 'abuse-distributed');
}

/** 앞 2분은 정상 로그인만 있는 기준 구간이다. 그 뒤 5분 동안 앞쪽 64개 주소가 주소마다 한도 바로 아래까지 틀린다. */
export function guessing({ startedAt }) {
  const slot = addressSlot();
  if (slot >= ATTACK_ADDRESSES && exec.vu.iterationInScenario === 0)
    sleep(
      ((slot - ATTACK_ADDRESSES) / (LOAD_ADDRESS_COUNT - ATTACK_ADDRESSES)) *
        NORMAL_LOGIN_SECONDS *
        run.scale,
    );
  const attacking = Date.now() - startedAt > BASELINE_SECONDS * 1_000 * run.scale;
  setPhase(attacking ? 'attack' : 'baseline');
  if (slot >= ATTACK_ADDRESSES) {
    logIn(poolMember(ATTACK_ACCOUNTS + slot - ATTACK_ADDRESSES), 'login');
    // 정상 로그인 합계는 초당 약 4번이고, 주소마다 600초에 40번이 안 돼 한도 아래다.
    return sleep(NORMAL_LOGIN_SECONDS + Math.random() * 2);
  }
  if (attacking) guess(slot);
  return sleep(2.1);
}
let guesses = 0;
function guess(slot) {
  if (guesses >= GUESSES_PER_ADDRESS) return;
  // 계정 하나를 5번까지만 틀린다. 잠긴 계정은 hash를 부르지 않는다.
  const account = slot * 24 + Math.floor(guesses / 5);
  guesses += 1;
  const person =
    run.profile === 'attack'
      ? poolMember(account)
      : member(`none${memberKey(run.serial, account)}`);
  logIn(wrongPassword(person), 'guess');
}

/** 가입 60%·재설정 30%·변경 10%. 준비를 먼저 끝내고 정한 시각에 마지막 요청만 보낸다. 응답이 늦어도 보내는 속도는 그대로다. */
export function burst({ startedAt }) {
  const index = exec.vu.idInTest - 1;
  sleep((index / run.users) * BURST_SEND_SECONDS * run.scale);
  const send = prepareBurst(index);
  const due =
    startedAt + BURST_PREPARE_SECONDS * 1_000 * run.scale + (index / BURST_PER_SECOND) * 1_000;
  const wait = (due - Date.now()) / 1_000;
  record('prepared', send && wait >= 0 ? 'ok' : 'error');
  if (!send || wait < 0) return null;
  sleep(wait);
  return send();
}

/** 준비가 끝나면 마지막 요청을 보내는 함수를, 끝내지 못하면 null을 준다. */
function prepareBurst(index) {
  const turn = index % 10;
  if (turn < 6) {
    const person = member(memberKey(run.serial, index));
    return prepareSignup(person) ? () => finishSignup(person) : null;
  }
  const place = Math.floor(index / 10) * 4 + turn - 6;
  const person = poolMember(burstAccount(attemptNumber, place));
  if (turn < 9) return prepareReset(person) ? () => resetPassword(person) : null;
  return logIn(person, 'prepare-login').outcome === 'ok' ? () => changePassword(person) : null;
}
