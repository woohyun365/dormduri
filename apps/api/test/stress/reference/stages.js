// 참조 환경에서 도는 부하 단계 표. 실행기(run-stage.mjs)와 k6 script가 함께 읽으므로 Node·k6 어느 쪽 module도 import하지 않는다.
// 순서는 회차 순서다. minutes는 부하를 보내는 시간이고, warmupMinutes 동안의 값은 판정에 쓰지 않는다.

export const LOAD_ADDRESS_COUNT = 128;
/** 섞음 한 반복의 가장 짧은 길이와, 같은 가상 사용자가 code 확인을 다시 보내기까지의 가장 짧은 간격. */
export const JOURNEY_SECONDS = 60;
export const CODE_CHECK_GAP_SECONDS = 61;
export const ACCOUNT_POOL_SIZE = 1_600;

// accounts 단계가 만든 계정의 몫. 정상 로그인은 0~799, 틀리는 계정은 800부터다. 대입은 0~1535를 계정마다 5번까지 틀리고, 그때 정상
// 로그인은 나머지 64개가 한다. 몰림은 비밀번호를 바꾸고 재설정하므로 대입 몫의 끝에서부터 240개씩 쓴다. H9가 방금 잠근 계정은 준비
// 로그인을 못 하므로 첫 몰림은 H9와 겹치지 않는다.
export const FAILURE_FROM = 800;
export const ATTACK_ACCOUNTS = 1_536;
const BURST_ACCOUNTS = 240;
export const DISTRIBUTED_FAILURES = Object.freeze({ perSecond: 3, seconds: 120 });
export const distributedFailureAccount = (iteration) =>
  FAILURE_FROM + 1 + (iteration % (DISTRIBUTED_FAILURES.perSecond * DISTRIBUTED_FAILURES.seconds));
/** 몰림 섞음이 attempt번째 실행에서 쓰는 계정. place는 0~239다. */
export const burstAccount = (attempt, place) => ATTACK_ACCOUNTS - attempt * BURST_ACCOUNTS + place;

/**
 * accounts 단계에서 한 사람이 계정을 만드는 간격. 한 주소의 code 확인이 60초에 5번을 넘지 않고, 계정이 거의 없을 때 가입끼리 부딪히는
 * 일을 줄인다(#1707). 간격만으로 없어지지는 않아 부딪힌 가입은 다시 보낸다.
 */
export const ACCOUNT_GAP_SECONDS = 30;
/** 준비 요청이 다른 요청과 부딪혀 503이면 wait 뒤에 다시 보낸다. 여섯 번까지다. 다른 답은 그대로 돌려준다. */
export function resendWhenBusy(send, wait) {
  let answer = send();
  for (let attempt = 1; attempt < 6 && answer.status === 503; attempt += 1) {
    wait();
    answer = send();
  }
  return answer;
}
/** code 메일은 API가 code를 쓸 수 있게 적기 조금 전에 닿는다. 준비 요청은 거절되지 않게 확인하기 전에 그만큼 기다린다. */
export const waitBeforeUsingCode = (operation, random) =>
  operation.startsWith('prepare-') ? 1 + random : 0;

/** 대입 단계에서 앞쪽 주소는 틀리고 나머지 주소는 이 간격으로 정상 로그인한다. */
export const ATTACK_ADDRESSES = 64;
export const NORMAL_LOGIN_SECONDS = 15;
/** 정상 로그인이 기준 구간의 첫 1초에 몰리지 않게 첫 로그인 전에 기다리는 시간. 한 간격 안에 고르게 흩어진다. */
export const waitBeforeFirstLogin = (slot) =>
  (Math.max(0, slot - ATTACK_ADDRESSES) / (LOAD_ADDRESS_COUNT - ATTACK_ADDRESSES)) *
  NORMAL_LOGIN_SECONDS;

/** 주소 하나마다의 한도(제품 값 그대로). 단계 표가 이 안에 드는지 test가 본다. */
export const ADDRESS_LIMITS = Object.freeze({
  codeCheck: { limit: 5, seconds: 60 },
  ticket: { limit: 60, seconds: 60 },
  connection: { limit: 30, seconds: 60 },
  notices: { limit: 60, seconds: 60 },
  session: { limit: 3_000, seconds: 60 },
  loginShort: { limit: 30, seconds: 60 },
  loginLong: { limit: 120, seconds: 600 },
});
/** 로그인한 계정 하나마다의 한도(제품 값 그대로). 경로마다 따로 센다. */
export const ACCOUNT_LIMITS = Object.freeze({ api: { limit: 60, seconds: 60 } });

/**
 * 회원의 속도. 회원은 로그인해 알림 연결을 쥐고 화면을 읽는 사람이다. mixed는 1분에 다섯 화면과 2분에 알림 1건이고, reconnect는 한 주소의
 * 회원이 다시 붙는 것만 보도록 화면과 알림을 줄인 양이다.
 */
export const MEMBER_PACES = Object.freeze({
  mixed: {
    loginsPerSecond: 4,
    screens: 5,
    unreadPerScreen: 1,
    roundSeconds: 60,
    notificationSeconds: 120,
  },
  reconnect: {
    loginsPerSecond: 0.4,
    screens: 1,
    unreadPerScreen: 0,
    roundSeconds: 240,
    notificationSeconds: 240,
  },
});
export const paceOf = ({ profile }) => MEMBER_PACES[profile] ?? MEMBER_PACES.mixed;
/** 회원이 모두 붙는 시간(초). 이 동안의 표본과 알림은 섞음의 양을 볼 때 쓰지 않는다. */
export const secondsToJoin = (members, { loginsPerSecond }) => members / loginsPerSecond + 30;
export const joinSeconds = (stage) =>
  stage.members ? secondsToJoin(stage.members, paceOf(stage)) : 0;
/** 회원이 쓰는 계정. 정상 로그인 몫(0~799)의 끝에서부터다. */
export const memberAccount = (index) => FAILURE_FROM - 1 - index;

/** 가입하는 사람의 browser가 차례로 보내는 방문 신호: 첫 화면을 연 때, 가입 화면을 연 때, 학교 이메일을 확인한 때. */
export const JOURNEY_SIGNALS = Object.freeze(['visited', 'signup_opened', 'school_email_verified']);

const journey = (users, minutes, more = {}) => ({
  script: 'journey',
  users,
  minutes,
  warmupMinutes: 0,
  ...more,
});
/** 섞음: 가입하는 사람과 같은 수의 회원이 함께 돈다. */
const mixed = (users, minutes, more = {}) => journey(users, minutes, { members: users, ...more });
/** 회원만 두고 도중에 운영의 무중단 전환으로 API를 바꾼다. 시각은 부하를 시작한 때부터의 초다. */
const rollover = (members, minutes, more) => ({
  script: 'members',
  users: members,
  members,
  minutes,
  warmupMinutes: 0,
  ...more,
});
const capacity = (profile, minutes, more = {}) => ({
  script: 'capacity',
  profile,
  users: LOAD_ADDRESS_COUNT,
  minutes,
  warmupMinutes: 0,
  ...more,
});

/** 한 주소의 로그인 한도(600초)를 다 쓰는 단계. 한도 저장소가 API process의 memory라 뒤에 재시작해 비운다. */
const emptiedAfter = { exhaustsLoginLimit: true, after: 'restart-api' };

export const STAGES = Object.freeze({
  // 배선 확인. 회차 순서에는 없고 판정하지 않는다.
  smoke: journey(3, 1),
  accounts: { script: 'accounts', users: LOAD_ADDRESS_COUNT, minutes: 8, warmupMinutes: 0 },
  idle: { script: 'public-read', profile: 'quiet', users: 2, minutes: 5, warmupMinutes: 0 },
  'journey-25': mixed(25, 2),
  'journey-50': mixed(50, 3),
  'journey-100': mixed(100, 5),
  'journey-237': mixed(237, 15, {
    warmupMinutes: 3,
    judged: ['cpu', 'connections', 'writes', 'conflicts', 'instance'],
  }),
  'compare-237': mixed(237, 10, { warmupMinutes: 3, profile: 'without-hash' }),
  // 5분 지표 12개가 온전히 들도록 재는 구간의 시작을 5분 경계에 맞춘다.
  'journey-100-long': mixed(100, 63, { warmupMinutes: 3, alignMinutes: 5, judged: ['credit'] }),
  // 인증만의 같은 크기. 섞음이 무엇을 더 쓰는지 견주는 값이고 판정에 쓰지 않는다.
  'auth-100': journey(100, 5),
  'auth-237': journey(237, 15, { warmupMinutes: 3 }),
  addresses: {
    script: 'addresses',
    profile: 'limits',
    users: 53,
    minutes: 12,
    warmupMinutes: 0,
    // 앞 단계가 남긴 로그인이 있으면 121번째보다 먼저 막힌다.
    before: 'restart-api',
    ...emptiedAfter,
  },
  // 실패 수는 로그인에 성공해야 지워진다. 같은 계정으로 다시 돌리면 한 번 만에 잠겨 hash를 부르지 않는다.
  attack: capacity('attack', 7, { ...emptiedAfter, runsPerAccounts: 1 }),
  'unknown-email': capacity('unknown-email', 7, emptiedAfter),
  h1: capacity('h1', 10, { requestsPerSecond: 1 }),
  h2: capacity('h2', 10, { requestsPerSecond: 2 }),
  h3: capacity('h3', 10, { requestsPerSecond: 5 }),
  h4: capacity('h4', 5, { requestsPerSecond: 10 }),
  h5: capacity('h5', 6, { requestsPerSecond: 20 }),
  h6: capacity('h6', 5, { requestsPerSecond: 3 }),
  h7: capacity('h7', 10, { requestsPerSecond: 5 }),
  h9: capacity('h9', 2, emptiedAfter),
  burst: capacity('burst', 8, { users: 600, requestsPerSecond: 5, runsPerAccounts: 3 }),
  'shared-address-20': {
    script: 'addresses',
    profile: 'shared',
    users: 20,
    minutes: 4,
    warmupMinutes: 0,
    addressIndex: 10,
    ...emptiedAfter,
  },
  'shared-address-40': {
    script: 'addresses',
    profile: 'shared',
    users: 40,
    minutes: 4,
    warmupMinutes: 0,
    addressIndex: 11,
    ...emptiedAfter,
  },
  // 한 주소가 API 재시작 앞뒤로 통과시킨 로그인 수. 저장소가 process memory라 재시작하면 비워진다.
  restart: {
    script: 'addresses',
    profile: 'restart',
    users: 1,
    minutes: 2,
    warmupMinutes: 0,
    addressIndex: 12,
    during: { afterSeconds: 15, command: 'restart-api' },
    ...emptiedAfter,
  },
  'public-read': {
    script: 'public-read',
    profile: 'steps',
    users: LOAD_ADDRESS_COUNT,
    minutes: 10,
    warmupMinutes: 0,
    journeyUsers: 50,
    members: 50,
  },
  'mail-delay-0': mixed(100, 5, { mailDelayMilliseconds: 0 }),
  'mail-delay-1000': mixed(100, 5, { mailDelayMilliseconds: 1_000 }),
  'threadpool-8': mixed(237, 8, { warmupMinutes: 3, apiSetting: 'threadpool-8' }),
  // 2분에 새 API를 준비하기 시작해 5분까지 보낼 곳을 바꾸고, 5분 동안 둘을 함께 둔 뒤 옛 API를 멈춘다.
  'two-apis': rollover(237, 12, {
    rollout: { prepareAfterSeconds: 120, switchBySeconds: 300, keepSeconds: 300 },
  }),
  // 새 API는 부하 전에 준비한다. 한 주소의 60명이 모두 붙은 뒤 보낼 곳을 바꾸고, 운영처럼 35초 뒤 옛 API를 멈춘다.
  'reconnect-60': rollover(60, 11, {
    profile: 'reconnect',
    addressIndex: 13,
    rollout: { switchAtSeconds: 210, keepSeconds: 35 },
  }),
  // 마지막으로 API를 다시 만든 뒤의 쉬는 heap. 500 단계 뒤의 heap을 같은 process에서 견준다.
  'heap-baseline': {
    script: 'public-read',
    profile: 'quiet',
    users: 2,
    minutes: 2,
    warmupMinutes: 0,
  },
  // 회원 500명이 붙는 데 2분이 조금 넘게 든다.
  'journey-500': mixed(500, 8, { warmupMinutes: 3 }),
  settle: { script: 'public-read', profile: 'quiet', users: 2, minutes: 11, warmupMinutes: 0 },
});

/** 공개 화면 읽기를 올리는 합계(초당). 단계 길이를 고르게 나눈다. */
export const PUBLIC_READ_STEPS = Object.freeze([10, 20, 30, 40, 50]);

/** 회차 순서. 판정하는 두 단계는 두 번씩이고, 비교 구간은 기준 5가 넘었을 때만 돌린다. API를 바꾸는 두 단계는 뒤에 둔다. */
export const RUN_ORDER = Object.freeze([
  'accounts',
  'idle',
  'journey-25',
  'journey-50',
  'journey-100',
  'journey-237',
  'journey-237',
  'compare-237',
  'journey-100-long',
  'journey-100-long',
  'auth-100',
  'auth-237',
  'addresses',
  'attack',
  'unknown-email',
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7', 'h9', 'burst'],
  'shared-address-20',
  'shared-address-40',
  'restart',
  'public-read',
  'mail-delay-0',
  'mail-delay-1000',
  'threadpool-8',
  'two-apis',
  'reconnect-60',
  'heap-baseline',
  'journey-500',
  'settle',
]);

/** accounts 단계가 만든 계정으로 로그인하는 단계인지. */
export const usesAccounts = ({ script, profile, members }) =>
  script === 'capacity' || script === 'addresses' || profile === 'without-hash' || Boolean(members);

/** 이 단계를 참조 host CPU 100%로 돌릴 때 줄어드는 burst(%). 기준 CPU 20%, 1시간에 4.17%가 찬다. */
export const burstNeeded = ({ minutes }) => (minutes * (100 - 20)) / 4.8 / 60;

/**
 * 이 반복이 틀린 비밀번호를 한 번 넣는지(10%)와 끝에서 계정을 잠그는지(2%). 난수로 고르면 한 주소의 가상 사용자들이 겹쳐 로그인
 * 한도를 넘을 수 있어, 같은 주소에서는 이어지는 두 반복 안에 한 번만 걸리게 차례로 정한다.
 */
export function loginFailurePlan(virtualUser, iteration) {
  const address = (virtualUser - 1) % LOAD_ADDRESS_COUNT;
  const turn = iteration * 4 + Math.floor((virtualUser - 1) / LOAD_ADDRESS_COUNT);
  return { wrongFirst: turn % 10 === address % 10, lockLast: turn % 50 === address % 50 };
}

/**
 * H1~H5 섞음에서 이 반복이 틀린 비밀번호를 넣을 차례면 몇 번째인지, 아니면 null. 반복 200번에 30번(15%)이다. 반복 번호로 계정을
 * 고르면 몇 계정에 몰려 잠기고, 잠긴 계정은 hash를 부르지 않는다.
 */
export function wrongPasswordTurn(iteration) {
  const place = (iteration % 200) - 160;
  return place >= 0 && place < 30 ? Math.floor(iteration / 200) * 30 + place : null;
}

/** 한 주소의 로그인 한도 창(600초) 동안 이 단계가 주소 하나에서 보낼 수 있는 가장 많은 로그인. 한도를 다 쓰는 단계는 셈하지 않는다. */
export function loginsPerAddress(stage) {
  if (stage.requestsPerSecond)
    return Math.ceil(
      (stage.requestsPerSecond * Math.min(600, stage.minutes * 60)) / LOAD_ADDRESS_COUNT,
    );
  const { members = 0 } = stage;
  if (stage.addressIndex !== undefined) return members;
  const users = stage.script === 'journey' ? stage.users : (stage.journeyUsers ?? 0);
  return worstAddressRequests({ users, members }).loginLong;
}

/** 회원 한 명이 60초에 가장 많이 부르는 읽기(안 읽은 수): 화면마다, 알림마다, 연결이 열릴 때. */
export const worstAccountReads = ({ screens, roundSeconds, notificationSeconds }) =>
  Math.floor((60 * screens) / roundSeconds) + 1 + Math.ceil(60 / notificationSeconds) + 1;
/** 회원 한 명이 60초에 session을 실어 보내는 가장 많은 요청: 화면, 안 읽은 수, 연결 ticket. */
const sessionRequests = (pace) =>
  Math.floor((60 * pace.screens) / pace.roundSeconds) + 1 + worstAccountReads(pace) + 1;

/**
 * 섞음에서 주소 하나가 어느 창에 보낼 수 있는 가장 많은 요청. 평균이 아니라 반복이 창 양 끝에 걸친 경우다. 회원은 단계에서 한 번
 * 로그인하고 한 번 붙는다. notices는 session 없이 읽는 공지 목록이고, session은 session을 실은 요청을 경로와 관계없이 더한 수다.
 */
export function worstAddressRequests({ users, members = 0 }) {
  const perAddress = Math.ceil(users / LOAD_ADDRESS_COUNT);
  const membersPerAddress = Math.ceil(members / LOAD_ADDRESS_COUNT);
  const logins = (seconds) => {
    if (!users) return membersPerAddress;
    const iterations = Math.floor(seconds / JOURNEY_SECONDS) + 1;
    const turns = iterations * 4;
    return (
      membersPerAddress +
      perAddress * iterations +
      Math.ceil(turns / 10) +
      Math.ceil(turns / 50) * 5
    );
  };
  return {
    codeCheck: perAddress * Math.ceil(60 / CODE_CHECK_GAP_SECONDS),
    ticket: membersPerAddress,
    connection: membersPerAddress,
    notices: membersPerAddress * 2,
    session: membersPerAddress * sessionRequests(MEMBER_PACES.mixed) + perAddress * 2,
    loginShort: logins(ADDRESS_LIMITS.loginShort.seconds),
    loginLong: logins(ADDRESS_LIMITS.loginLong.seconds),
  };
}

/**
 * 주소 하나가 60초에 보낼 수 있는 가장 많은 방문 신호. 가입하는 사람은 한 반복에 셋이고, 공개 화면 읽기와 한 주소를 함께 쓰는 로그인은
 * 화면을 연 사람마다 하나다.
 */
export function worstEntrySignals({ script, profile, users, journeyUsers = 0 }) {
  if (profile === 'shared') return users;
  const signingUp = script === 'journey' || profile === 'limits' ? users : journeyUsers;
  const iterations = Math.floor(60 / JOURNEY_SECONDS) + 1;
  const pages = profile === 'steps' ? Math.max(...PUBLIC_READ_STEPS) * 60 : 0;
  return (
    Math.ceil(signingUp / LOAD_ADDRESS_COUNT) * iterations * JOURNEY_SIGNALS.length +
    Math.ceil(pages / LOAD_ADDRESS_COUNT)
  );
}
