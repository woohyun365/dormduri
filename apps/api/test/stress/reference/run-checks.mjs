// 단계를 시작하기 전의 확인과 k6에 줄 값. 모두 값만 받아 답하고, 읽고 부르는 일은 run-stage.mjs가 한다.
import { evaluateStressTarget } from '../safety/stress-target.guard.ts';
import { seriesSum, seriesValue } from './measure.mjs';
import { ACCOUNT_POOL_SIZE, burstNeeded, memberAccount, paceOf, usesAccounts } from './stages.js';

/** 전체를 켠 때와 참조 host를 만든 때부터 이 시간 안에 끝나지 않을 단계는 시작하지 않는다. */
export const MAX_STACK_HOURS = 11;
const MAX_HOST_HOURS = 31;
/** 단계 앞뒤로 표본을 켜고 메일이 다 나가기를 기다리는 몫(분). */
const AROUND_MINUTES = 2;
const MINUTE_MS = 60_000;

/** 부하를 보내면 안 되는 이유. 비어 있을 때만 시작한다. 이름은 운영과 같으므로 주소·회차 id·나가는 연결 규칙으로 가른다. */
export function targetProblems({
  runId,
  sinkRunId,
  referenceAddress,
  environment,
  k6UserId,
  ruleset,
}) {
  const guard = evaluateStressTarget({
    targetUrl: `https://${referenceAddress}`,
    stressEnv: environment.STRESS_ENV,
    nodeEnv: environment.NODE_ENV,
  });
  return [
    [!environment.STRESS_ALLOW_PRODUCTION, 'STRESS_ALLOW_PRODUCTION is set'],
    [
      !/dormduri\.com/iu.test(environment.STRESS_ALLOWED_HOSTS ?? ''),
      'STRESS_ALLOWED_HOSTS has a production name',
    ],
    [
      guard.allowed && guard.target.isPrivateNetworkTarget,
      'the target is not a private address the stress guard allows',
    ],
    [Boolean(runId) && sinkRunId === runId, 'the mail server is not of this run'],
    [
      egressIsLimited(ruleset, { k6UserId, referenceAddress }),
      'the egress rules of the k6 user are missing or changed',
    ],
  ]
    .filter(([holds]) => !holds)
    .map(([, problem]) => problem);
}

const matches = ({ expr }, field, right) =>
  expr.some(
    ({ match }) =>
      match?.op === '==' &&
      match.right === right &&
      Object.values(match.left).some((left) => left.field === field || left.key === field),
  );

/** 실제로 걸린 규칙(nft -j). k6 사용자는 k6_out으로 가고, 그 안의 허용은 참조 host뿐이며 끝은 조건 없는 거절이다. */
function egressIsLimited(ruleset, { k6UserId, referenceAddress }) {
  const rules = (ruleset?.nftables ?? []).flatMap(({ rule }) => (rule ? [rule] : []));
  const chain = rules.filter((rule) => rule.chain === 'k6_out');
  const last = chain.at(-1);
  return (
    Number.isInteger(k6UserId) &&
    rules.some(
      (rule) =>
        rule.chain === 'output' &&
        matches(rule, 'skuid', k6UserId) &&
        rule.expr.some(({ jump }) => jump?.target === 'k6_out'),
    ) &&
    chain
      .filter(({ expr }) => expr.some((entry) => 'accept' in entry))
      .every((rule) => matches(rule, 'daddr', referenceAddress)) &&
    Boolean(last?.expr.some(({ reject }) => reject)) &&
    !last.expr.some(({ match }) => match)
  );
}

/** 재는 구간(쉬는 시간 뒤)이 정한 분 경계에서 시작하는 가장 이른 시각. */
export function alignedStart(now, { warmupMinutes, alignMinutes }) {
  if (!alignMinutes) return now;
  const step = alignMinutes * MINUTE_MS;
  const warmup = warmupMinutes * MINUTE_MS;
  return Math.ceil((now + warmup) / step) * step - warmup;
}

export function startProblems({ stage, now, createdAt, hostCreatedAt = createdAt, burstPercent }) {
  const end = alignedStart(now, stage) + (stage.minutes + AROUND_MINUTES) * MINUTE_MS;
  const needed = burstNeeded(stage);
  return [
    [
      createdAt <= now && end <= createdAt + MAX_STACK_HOURS * 60 * MINUTE_MS,
      `the stage would not end within ${MAX_STACK_HOURS} hours of turning on the whole stack`,
    ],
    [
      end <= hostCreatedAt + MAX_HOST_HOURS * 60 * MINUTE_MS,
      `the stage would not end within ${MAX_HOST_HOURS} hours of making the reference host`,
    ],
    [
      burstPercent > needed,
      `CPU burst left ${burstPercent ?? 'not read'}%, the stage may use ${needed.toFixed(1)}%`,
    ],
  ]
    .filter(([holds]) => !holds)
    .map(([, problem]) => problem);
}

/** 미리 만든 계정으로 이 단계를 돌릴 수 없는 이유. */
export function accountProblems({ stage, accountSerial, attempt }) {
  if (usesAccounts(stage) && accountSerial === null) return ['the accounts stage has not finished'];
  if (attempt > (stage.runsPerAccounts ?? Infinity))
    return [`these accounts allow ${stage.runsPerAccounts} runs, run the accounts stage again`];
  return [];
}

/** 운영의 무중단 배포가 API를 하나 더 띄우는 하한(infra/user-host/api/ssm/rollout.sh). */
const TWO_API_MEMORY_KIB = 786_432;
export const memoryProblems = (availableKiB) =>
  availableKiB >= TWO_API_MEMORY_KIB
    ? []
    : [
        `memory left ${Number.isFinite(availableKiB) ? `${availableKiB} KiB` : 'not read'}, two APIs need ${TWO_API_MEMORY_KIB} KiB`,
      ];

/** 단계보다 먼저 시작해 뒤에 멈추는 몫(초). 멈추지 못해도 이만큼 지나면 스스로 끝난다. */
const NOTIFICATION_MARGIN_SECONDS = 120;
/** start-notifications에 줄 인자: 계정을 만든 번호, 회원마다의 간격(초), 길이(초), 회원의 계정 번호. */
export function notificationArguments({ stage, accountSerial }) {
  const accounts = Array.from(
    { length: stage.members },
    (_, index) => memberAccount(index) % (stage.accounts || ACCOUNT_POOL_SIZE),
  );
  const seconds = (stage.minutes + (stage.alignMinutes ?? 0)) * 60 + NOTIFICATION_MARGIN_SECONDS;
  return [accountSerial, paceOf(stage).notificationSeconds, seconds, accounts.join(',')];
}

/** 참조 host의 시계가 부하 host보다 앞선 시간(ms). 도착 지연은 이만큼 짧게 보인다. */
export function clockOffset(answers) {
  const [best] = answers.toSorted(
    (left, right) => left.answeredAt - left.sentAt - (right.answeredAt - right.sentAt),
  );
  return best ? Math.round(best.remote - (best.sentAt + best.answeredAt) / 2) : null;
}

const apisOf = ({ apis, api }) => (apis ? apis.map(({ values: own }) => own) : [api]);
const mailCount = (wanted) => (sample) =>
  apisOf(sample).reduce(
    (sum, api) =>
      sum + seriesSum(api, 'api_auth_mail_dispatch_total', ({ outcome }) => outcome === wanted),
    0,
  );
const mailSent = mailCount('accepted');
const mailUnknown = mailCount('unknown');
/** 대기열은 DB에 하나이고 발송기를 도는 API가 잰다. 둘이면 값을 낸 쪽이 모두 0이어야 비었다. */
const mailQueueEmpty = (sample) => {
  const lags = apisOf(sample)
    .map((api) => seriesValue(api, 'api_auth_mail_outbox_lag_seconds'))
    .filter((lag) => lag !== null);
  return lags.length > 0 && lags.every((lag) => lag === 0);
};
/** 마지막 표본 넷(15초) 동안 대기열이 비고 수가 그대로면 API가 보낸 수와 결과를 모르는 수, 아니면 null. */
export function quietMailCounts(samples) {
  const last = samples.slice(-4);
  const [first] = last;
  const quiet =
    last.length === 4 &&
    last.every(
      (sample) =>
        mailSent(sample) === mailSent(first) &&
        mailUnknown(sample) === mailUnknown(first) &&
        mailQueueEmpty(sample),
    );
  return quiet ? { api: mailSent(first), unknown: mailUnknown(first) } : null;
}

/**
 * 가짜 메일 서버가 받은 수와 API가 보냈다고 센 수의 차이가 다르면 메일이 다른 곳으로 갔을 수 있다. API가 답을 받지 못해 결과를 모르는
 * 메일(unknown)은 닿았을 수도 아닐 수도 있어 그만큼은 더 받아도 맞는 것으로 본다.
 */
export function mailProblem({ sink, api }) {
  const [received, sent] = [sink.after - sink.before, api.after - api.before];
  return received >= sent && received <= sent + (api.unknown ?? 0)
    ? null
    : `the mail server received ${received} and the API counted ${sent} (unknown ${api.unknown ?? 0})`;
}

/**
 * 메일 수를 견줄 때마다 기준을 그때의 수로 옮긴다. 작업을 받은 새 API는 메일 수를 0에서 세므로 그때는 기준도 0에서 센다. 메일 서버는
 * 그대로라 받은 수는 이어서 센다.
 */
export function mailLedger(first) {
  let before = first;
  return {
    compare(now) {
      const problem = mailProblem({
        sink: { before: before.sink, after: now.sink },
        api: { before: before.api, after: now.api, unknown: now.unknown - before.unknown },
      });
      before = now;
      return problem;
    },
    countFromZero() {
      before = { ...before, api: 0, unknown: 0 };
    },
  };
}

const HIDDEN = [
  [/[\w.+-]+@[\w.-]+/gu, '<email>'],
  [/\bLt\.[a-z0-9.]+/gu, '<password>'],
  [/Bearer\s+\S+/gu, 'Bearer <token>'],
  [/(__Host-[\w-]+)=[^;\s]+/gu, '$1=<cookie>'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/gu, '<address>'],
  [/(?<![\d.])[1-9]\d{5}(?!\d)/gu, '<code>'],
];
/** k6가 낸 글을 파일에 쓰기 전에 가린다. */
export function redact(text, secrets = []) {
  const known = secrets.reduce((shown, secret) => shown.replaceAll(secret, '<secret>'), text);
  return HIDDEN.reduce((shown, [pattern, label]) => shown.replace(pattern, label), known);
}

/** 실패를 기록과 결과 줄 하나에 적을 글. 명령의 오류에는 그 명령의 출력이 여러 줄로 붙는다. */
export const problemText = (error, secrets = []) =>
  redact(String(error.message), secrets).replace(/\s+/gu, ' ').trim();

/**
 * 앞 실행의 결과 디렉터리(이름은 '<번호>-<단계>')에서 이번 번호, 계정을 만든 번호, 그 계정으로 같은 단계를 몇 번째 돌리는지를 정한다.
 * 끝까지 가지 못한 계정 단계의 계정은 쓰지 않는다.
 */
export function nextSerial(earlier, stage) {
  const done = earlier.flatMap(({ name, completed, refused }) => {
    const [, serial, of] = /^(\d{2})-(.+)$/u.exec(name) ?? [];
    return serial ? [{ serial: Number(serial), of, completed, refused }] : [];
  });
  const last = (runs) => runs.reduce((most, one) => Math.max(most, one.serial), 0);
  const serial = last(done) + 1;
  const accounts = last(done.filter(({ of, completed }) => of === 'accounts' && completed));
  // 계정 단계는 이번 번호로 새 계정을 만들고, 그 밖의 단계는 마지막에 만든 계정을 쓴다.
  const accountSerial = stage === 'accounts' ? serial : accounts || null;
  const attempts = done.filter(
    (one) => one.of === stage && !one.refused && one.serial > (accountSerial ?? 0),
  );
  return { serial, accountSerial, attempt: attempts.length + 1 };
}

/** 부하 host가 쓰는 주소 범위 목록에서 한 주소. */
function addressAt(ranges, index) {
  const addresses = ranges.split(',').flatMap((range) => {
    const [first, last] = range.split('-').map((address) => address.split('.'));
    const [from, to] = [Number(first[3]), Number(last[3])];
    return Array.from({ length: to - from + 1 }, (_, offset) =>
      [...first.slice(0, 3), from + offset].join('.'),
    );
  });
  return addresses[index];
}

/** run-k6.sh에 줄 인자와 환경 변수. token은 process 목록에 보이지 않게 환경 변수로만 준다. */
export function k6Command({
  stage,
  run,
  serial,
  accountSerial,
  attempt,
  token,
  localAddresses,
  scripts,
  output,
  environment,
}) {
  const inherited = Object.entries(environment).filter(([name]) => !/^(K6|STRESS)_/u.test(name));
  return {
    args: [
      'run',
      '--quiet',
      '--no-color',
      '--local-ips',
      stage.addressIndex === undefined
        ? localAddresses
        : addressAt(localAddresses, stage.addressIndex),
      '--out',
      `csv=${output}/k6.csv.gz`,
      `${scripts}/${stage.script}.k6.js`,
    ],
    environment: {
      ...Object.fromEntries(inherited),
      K6_CSV_TIME_FORMAT: 'unix_milli',
      LOAD_TEST_RUN_ID: run.LOAD_TEST_RUN_ID,
      LOAD_TEST_REFERENCE_ADDRESS: run.LOAD_TEST_REFERENCE_ADDRESS,
      LOAD_TEST_READER_TOKEN: token,
      LOAD_TEST_SERIAL: String(serial),
      LOAD_TEST_ACCOUNT_SERIAL: String(accountSerial ?? serial),
      LOAD_TEST_ATTEMPT: String(attempt),
      LOAD_TEST_PROFILE: stage.profile ?? '',
      LOAD_TEST_USERS: String(stage.users),
      LOAD_TEST_MEMBERS: String(stage.members ?? 0),
      LOAD_TEST_SECONDS: String(stage.minutes * 60),
      LOAD_TEST_JOURNEY_USERS: String(stage.journeyUsers ?? 0),
      LOAD_TEST_ADDRESS_INDEX: String(stage.addressIndex ?? ''),
      LOAD_TEST_WITNESS_ADDRESS: addressAt(localAddresses, 2),
      LOAD_TEST_SCALE: String(stage.scale ?? 1),
      LOAD_TEST_ACCOUNTS: String(stage.accounts ?? ''),
    },
  };
}
