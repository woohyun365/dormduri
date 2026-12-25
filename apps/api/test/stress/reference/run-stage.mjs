#!/usr/bin/env node
// 부하 단계 하나를 시작 확인부터 메일 수 대조까지 돌린다. 부하 host에서 root로 돈다(README.md '돌리기').
//   run-stage.mjs <단계> --created-at <묶음을 전체로 켠 UTC 시각> [--host-created-at <참조 host를 먼저 만든 UTC 시각>]
//   run-stage.mjs <단계> --rehearsal [--users n] [--seconds n] [--scale n] [--accounts n]   local 배선 확인. 판정에 쓰지 않는다
// 결과는 /opt/dormduri-load-test/results/<번호>-<단계>/에 남는다. exit: 0 끝남, 1 시작하지 않음, 2 단계가 끝까지 가지 않음,
// 3 메일 수가 다름(회차를 멈춘다).
import { execFile, spawn } from 'node:child_process';
import {
  chownSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';

import { seriesSum, seriesValue } from './measure.mjs';
import { performRollout, prepareApi, startWithOneApi } from './rollout.mjs';
import {
  accountProblems,
  alignedStart,
  clockOffset,
  k6Command,
  mailProblem,
  memoryProblems,
  nextSerial,
  notificationArguments,
  problemText,
  redact,
  startProblems,
  targetProblems,
} from './run-checks.mjs';
import { STAGES, paceOf } from './stages.js';

const execute = promisify(execFile);
// 부하 host에 놓인 환경 도구. 저장소가 아니라 그 host의 파일을 부르므로 다른 곳에서는 여기서 멈춘다.
const TOOLS = '/opt/dormduri-load-test/tools/infra/load-test/scripts';
const tool = (name) => import(pathToFileURL(join(TOOLS, name)).href);
const { imageFingerprint } = await tool('preflight.mjs');
const { INPUTS, LOAD_HOST_ROOT, readRunEnvironment, referenceCommand, referenceShell } =
  await tool('run-context.mjs');
const RESULTS = join(LOAD_HOST_ROOT, 'results');
const K6_USER = 'dormduri-k6';
const DEFAULT_MAIL_DELAY_MS = 200;
const MAIL_WAIT_MS = 10 * 60_000;
const SAMPLE_WAIT_MS = 60_000;
const CLOCK_ROUNDS = 10;
const IMAGES = ['web', 'ingress', 'api'];
const pause = (ms) => new Promise((done) => setTimeout(done, Math.max(0, ms)));
const say = (line) => process.stdout.write(`${line}\n`);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    'created-at': { type: 'string' },
    'host-created-at': { type: 'string' },
    rehearsal: { type: 'boolean', default: false },
    ...Object.fromEntries(
      ['users', 'seconds', 'scale', 'accounts'].map((name) => [name, { type: 'string' }]),
    ),
  },
});
const name = positionals[0];
if (!Object.hasOwn(STAGES, name ?? '')) refuse([`unknown stage: ${name}`]);
const stage = stageOf(STAGES[name], values);
const run = readRunEnvironment();
const token = readFileSync(join(INPUTS, 'reference/mail-sink/token'), 'utf8').trim();

function refuse(problems) {
  for (const problem of problems) say(`REFUSED ${redact(problem)}`);
  process.exit(1);
}

function stageOf(planned, { rehearsal, users, seconds, scale, accounts }) {
  if (!rehearsal) {
    if (users ?? seconds ?? scale ?? accounts)
      refuse(['the stage sizes change only in a rehearsal']);
    return planned;
  }
  return {
    ...planned,
    warmupMinutes: 0,
    alignMinutes: undefined,
    users: Number(users ?? planned.users),
    minutes: seconds ? Number(seconds) / 60 : planned.minutes,
    scale: Number(scale ?? 1),
    accounts: accounts && Number(accounts),
    journeyUsers: planned.journeyUsers && Math.min(3, planned.journeyUsers),
    members:
      planned.members &&
      (planned.journeyUsers ? Math.min(3, planned.members) : Number(users ?? planned.members)),
  };
}

async function reader(method, path, body) {
  const response = await fetch(`http://${run.LOAD_TEST_REFERENCE_ADDRESS}:8026${path}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`the mail server answered ${response.status}`);
  return response.json();
}

const userId = async (flag) => Number((await execute('id', [flag, K6_USER])).stdout.trim());

/** 참조 host의 남은 burst(%). 40분 안의 마지막 5분 값이다. */
async function burstPercent(directory) {
  const out = join(directory, 'aws-before.json');
  const now = Date.now();
  const iso = (time) => new Date(time).toISOString();
  // 끝 구간은 아직 비어 있어 exit 1일 수 있다. 파일이 없으면 읽지 못한 것이다.
  await execute('node', [
    join(TOOLS, 'samples.mjs'),
    'aws',
    ...['--from', iso(now - 40 * 60_000), '--to', iso(now), '--out', out],
  ]).catch(() => null);
  if (!existsSync(out)) return null;
  const { series } = JSON.parse(readFileSync(out, 'utf8'));
  return series.find(({ metric }) => metric === 'BurstCapacityPercentage')?.points.at(-1)?.value;
}

const containers = async () => JSON.parse(await referenceCommand(run, 'containers'));
const serviceOf = ({ Config }) => Config.Labels['com.docker.compose.service'];
const apiEnvironment = async () =>
  JSON.stringify((await containers()).find((one) => serviceOf(one) === 'api').Config.Env.sort());

/** 도는 container의 image가 회차 값에 적힌 digest로 받은 것과 같은지. */
async function imagesMatch() {
  const tag = (image) => `dormduri-load-test/${image}:run`;
  const { stdout } = await execute('docker', ['image', 'inspect', ...IMAGES.map(tag)], {
    maxBuffer: 16 * 1024 * 1024,
  });
  const wanted = JSON.parse(stdout);
  const actual = JSON.parse(await referenceCommand(run, 'images'));
  const running = await containers();
  return IMAGES.every((image) => {
    const digest = run[`LOAD_TEST_${image.toUpperCase()}_DIGEST`];
    const local = wanted.find(({ RepoTags }) => RepoTags.includes(tag(image)));
    const remote = actual.find(({ RepoTags }) => RepoTags.includes(tag(image)));
    return (
      local?.RepoDigests.some((reference) => reference.endsWith(`@${digest}`)) &&
      imageFingerprint(local) === imageFingerprint(remote) &&
      running.some((one) => serviceOf(one) === image && one.Image === remote.Id)
    );
  });
}

const readSamples = (path) =>
  existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .slice(0, -1)
        .map((line) => JSON.parse(line))
    : [];

/** 표본을 켜고 세 곳의 첫 표본이 모두 온 뒤에 돌아온다. */
async function startSamples(path) {
  const child = spawn('node', [join(TOOLS, 'samples.mjs'), 'collect', '--out', path], {
    stdio: 'ignore',
  });
  const ended = new Promise((done) => child.on('close', done));
  const stop = async () => {
    child.kill('SIGTERM');
    await ended;
  };
  const deadline = Date.now() + SAMPLE_WAIT_MS;
  while (Date.now() < deadline) {
    await pause(1_000);
    const usable = readSamples(path).filter(({ error }) => !error);
    if (new Set(usable.map(({ source }) => source)).size === 3) return stop;
  }
  await stop();
  throw new Error('the samples did not start');
}

const command = (name) => referenceCommand(run, name);

/** 참조 host 시계와의 차이(ms). 읽지 못하면 null이고 단계는 그대로 간다. */
async function clockDifference() {
  const [shell, ...args] = referenceShell(run, 'clock');
  const child = spawn(shell, args, { stdio: ['pipe', 'pipe', 'ignore'], timeout: 30_000 });
  const ended = new Promise((done) => child.on('close', done).on('error', done));
  child.stdin.on('error', () => {});
  const answers = [];
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  for (let round = 0; round < CLOCK_ROUNDS; round += 1) {
    const sentAt = Date.now();
    child.stdin.write('\n');
    const { value, done } = await lines.next();
    if (done) break;
    answers.push({ sentAt, answeredAt: Date.now(), remote: Number(value) * 1_000 });
  }
  child.stdin.end();
  await ended;
  return clockOffset(answers);
}

const apisOf = ({ apis, api }) => (apis ? apis.map(({ values: own }) => own) : [api]);
const mailSent = (sample) =>
  apisOf(sample).reduce(
    (sent, api) =>
      sent +
      seriesSum(api, 'api_auth_mail_dispatch_total', ({ outcome }) => outcome === 'accepted'),
    0,
  );
/** 대기열은 DB에 하나이고 발송기를 도는 API가 잰다. 둘이면 값을 낸 쪽이 모두 0이어야 비었다. */
const mailQueueEmpty = (sample) => {
  const lags = apisOf(sample)
    .map((api) => seriesValue(api, 'api_auth_mail_outbox_lag_seconds'))
    .filter((lag) => lag !== null);
  return lags.length > 0 && lags.every((lag) => lag === 0);
};

/** 대기열이 비고 보낸 수가 15초 동안 그대로인 때의 두 수. since 앞의 표본은 그 뒤에 나간 메일을 모르므로 보지 않는다. */
async function settledMail(samplesPath, since = 0) {
  const deadline = Date.now() + MAIL_WAIT_MS;
  while (Date.now() < deadline) {
    const last = readSamples(samplesPath)
      .filter(
        ({ source, at, api }) =>
          source === 'reference' && Date.parse(at) >= since && api && Object.keys(api).length,
      )
      .slice(-4);
    const [first] = last;
    const quiet =
      last.length === 4 &&
      last.every((sample) => mailSent(sample) === mailSent(first) && mailQueueEmpty(sample));
    const { accepted } = await reader('GET', '/v1/stats');
    if (quiet) return { sink: accepted, api: mailSent(first) };
    await pause(5_000);
  }
  throw new Error('the mail queue did not become empty');
}

/** k6를 돌리고 가린 출력을 남긴다. */
async function runK6(directory, numbers) {
  const output = join(directory, 'k6');
  mkdirSync(output, { mode: 0o700 });
  chownSync(output, await userId('-u'), await userId('-g'));
  const { args, environment } = k6Command({
    ...{ stage, run, token, output, ...numbers },
    localAddresses: readFileSync(join(LOAD_HOST_ROOT, 'local-ips'), 'utf8').trim(),
    scripts: join(import.meta.dirname, 'k6'),
    environment: process.env,
  });
  const child = spawn('bash', [join(TOOLS, 'run-k6.sh'), ...args], { env: environment });
  let text = '';
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding('utf8').on('data', (chunk) => (text += chunk));
  const exit = await new Promise((done) => child.on('close', done));
  writeFileSync(join(directory, 'k6.log'), redact(text, [token]), { mode: 0o600 });
  renameSync(join(output, 'k6.csv.gz'), join(directory, 'k6.csv.gz'));
  return exit;
}

const statements = (path) =>
  execute('node', [join(TOOLS, 'samples.mjs'), 'statements', '--out', path]);

/** 앞 실행 하나가 어떻게 끝났는지. 기록을 남기지 못하고 끊긴 단계는 이름만 안다. */
function earlierRun(directory) {
  const path = join(RESULTS, directory, 'stage.json');
  const { completed, refused } = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return { name: directory, completed, refused };
}

async function main() {
  const reasons = targetProblems({
    runId: run.LOAD_TEST_RUN_ID,
    sinkRunId: (await reader('GET', '/v1/run').catch(() => null))?.runId,
    referenceAddress: run.LOAD_TEST_REFERENCE_ADDRESS,
    environment: process.env,
    k6UserId: await userId('-u').catch(() => null),
    ruleset: await execute('nft', ['-j', 'list', 'table', 'inet', 'dormduri_load_test'])
      .then(({ stdout }) => JSON.parse(stdout))
      .catch(() => null),
  });
  if (reasons.length) refuse(reasons);

  mkdirSync(RESULTS, { recursive: true });
  const numbers = nextSerial(readdirSync(RESULTS).map(earlierRun), name);
  const missing = accountProblems({ stage, ...numbers });
  if (missing.length) refuse(missing);
  const id = `${String(numbers.serial).padStart(2, '0')}-${name}`;
  const directory = join(RESULTS, id);
  mkdirSync(directory);
  const samplesPath = join(directory, 'samples.jsonl');
  const record = {
    ...{ id, stage: name, ...numbers, users: stage.users, rehearsal: values.rehearsal },
    ...(stage.members ? { members: stage.members, pace: paceOf(stage) } : {}),
  };
  const save = () =>
    writeFileSync(join(directory, 'stage.json'), `${JSON.stringify(record, null, 1)}\n`);

  if (!values.rehearsal) {
    record.burstStartPercent = (await burstPercent(directory)) ?? null;
    const problems = startProblems({
      stage,
      now: Date.now(),
      createdAt: Date.parse(values['created-at']),
      hostCreatedAt: Date.parse(values['host-created-at'] ?? values['created-at']),
      burstPercent: record.burstStartPercent,
    });
    if (problems.length) {
      record.refused = true;
      save();
      refuse(problems);
    }
  }

  const undo = [];
  // 단계가 어떻게 끝나든 한도 저장소를 비운다. 표본을 끈 뒤 마지막에 한다.
  if (stage.after) undo.push(() => referenceCommand(run, stage.after));
  try {
    if (stage.rollout) {
      await startWithOneApi(command, undo);
      const problems = memoryProblems(Number.parseInt(await command('available-memory'), 10));
      if (problems.length) {
        record.refused = true;
        save();
        refuse(problems);
      }
    }
    if (stage.apiSetting) {
      const original = await apiEnvironment();
      undo.push(async () => {
        await referenceCommand(run, 'recreate-api');
        if ((await apiEnvironment()) !== original)
          throw new Error('the API setting did not return');
      });
      await referenceCommand(run, `recreate-api-${stage.apiSetting}`);
    }
    if (stage.mailDelayMilliseconds !== undefined) {
      undo.push(() => reader('PUT', '/v1/delay', { delayMs: DEFAULT_MAIL_DELAY_MS }));
      await reader('PUT', '/v1/delay', { delayMs: stage.mailDelayMilliseconds });
    }
    if (stage.before) await referenceCommand(run, stage.before);
    record.imagesMatch = await imagesMatch().catch(() => null);
    record.heapLimitBytes = Number(await referenceCommand(run, 'heap-limit'));
    undo.push(await startSamples(samplesPath));

    let mail = await settledMail(samplesPath);
    const compareMail = async (since) => {
      const now = await settledMail(samplesPath, since);
      record.mailProblem ??= mailProblem({
        sink: { before: mail.sink, after: now.sink },
        api: { before: mail.api, after: now.api },
      });
      mail = now;
    };
    // 작업을 받은 새 API는 메일 수를 0에서 센다. 회원만 두는 단계는 메일을 보내지 않는다.
    const beforeHandOver = async () => {
      await compareMail();
      mail.api = 0;
    };
    // 새 API를 부하 전에 준비하는 단계. 도중에 준비하는 단계는 performRollout이 한다.
    if (stage.rollout && stage.rollout.prepareAfterSeconds === undefined)
      await prepareApi(command, beforeHandOver);
    await statements(join(directory, 'statements-before.jsonl'));
    const endNotifications = stage.members ? await startNotifications(directory, numbers) : null;
    if (endNotifications) undo.push(endNotifications);

    const startedAt = alignedStart(Date.now(), stage);
    record.startedAt = new Date(startedAt).toISOString();
    await pause(startedAt - Date.now());
    say(`STARTED ${id} users=${stage.users} minutes=${stage.minutes}`);
    // k6가 도는 동안의 실패는 붙잡아 두었다가 k6가 끝난 뒤에 단계의 실패로 남긴다.
    const during = Promise.resolve(
      stage.rollout
        ? performRollout({
            ...{ plan: stage.rollout, startedAt, times: (record.rollout = {}), command, pause },
            beforeHandOver,
          })
        : stage.during && restartDuring(stage.during, compareMail, () => (mail.api = 0)),
    ).then(
      () => null,
      (error) => problemText(error, [token]),
    );
    record.k6Exit = await runK6(directory, numbers);
    record.duringProblem = (await during) ?? undefined;
    const end = Date.now();
    // 끄지 못하면 쓴 수가 없어 판정기가 이 단계를 무효로 본다. 나머지 기록은 이어서 남긴다.
    await endNotifications?.().catch((error) => {
      record.notificationProblem = problemText(error, [token]);
    });
    await statements(join(directory, 'statements-after.jsonl'));
    record.from = new Date(startedAt + stage.warmupMinutes * 60_000).toISOString();
    record.to = new Date(Math.min(end, startedAt + stage.minutes * 60_000)).toISOString();
    record.completed = record.k6Exit === 0 && !record.duringProblem;
    save();
    await compareMail(end);
    save();
  } finally {
    // 하나가 실패해도 나머지는 되돌린다.
    for (const step of undo.reverse())
      await step().catch((error) => {
        record.undoProblem = problemText(error, [token]);
      });
    save();
  }
  say(
    `ENDED ${id} k6=${record.k6Exit} images=${record.imagesMatch} during=${record.duringProblem ?? 'done'} mail=${record.mailProblem ?? 'same'} undo=${record.undoProblem ?? 'done'}`,
  );
  return record.mailProblem ? 3 : record.completed && !record.undoProblem ? 0 : 2;
}

/**
 * 회원의 알림을 만드는 명령을 켜고, 끄는 함수를 준다. 끄면 초마다 쓴 수와 단계 앞뒤의 시계 차이를 남긴다. 두 번 불러도 한 번만 끈다.
 */
async function startNotifications(directory, { accountSerial }) {
  const beforeMs = await clockDifference().catch(() => null);
  await referenceCommand(
    run,
    'start-notifications',
    notificationArguments({ stage, accountSerial }),
  );
  let ended = false;
  return async () => {
    if (ended) return;
    ended = true;
    const { written, failed } = JSON.parse(await command('stop-notifications'));
    const clock = { beforeMs, afterMs: await clockDifference().catch(() => null) };
    writeFileSync(
      join(directory, 'notifications.json'),
      `${JSON.stringify({ written, failed, clock })}\n`,
    );
  };
}

/** 부하 도중 API를 재시작한다. API의 수가 0으로 돌아가므로 바로 앞에서 한 번 대조한다. 이 단계는 메일을 보내지 않아 지난 표본으로 본다. */
async function restartDuring({ afterSeconds, command }, compareMail, onRestart) {
  await pause(afterSeconds * 1_000);
  await compareMail();
  await referenceCommand(run, command);
  onRestart();
}

process.exitCode = await main().catch((error) => {
  say(`FAILED ${problemText(error, [token])}`);
  return 2;
});
