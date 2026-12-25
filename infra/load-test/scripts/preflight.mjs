#!/usr/bin/env node
// 부하를 시작하기 전 점검(infra/load-test/README.md '시작 전 점검'). 모두 맞아야 통과이고, 읽지 못한 항목은 실패다. 부하 host에서
// root로 돈다. 운영 주소는 환경 변수로만 받고 출력에는 주소를 쓰지 않는다.
//   LOAD_TEST_PRODUCTION_PUBLIC_ADDRESS, LOAD_TEST_PRODUCTION_PRIVATE_ADDRESS, OPERATOR_CHECK(account-checks.mjs before-run의 한 줄)
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { get } from 'node:http';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { ALLOWED_API_ENVIRONMENT } from './compose-contract.mjs';
import { INPUTS, LOAD_HOST_ROOT, readRunEnvironment, referenceCommand } from './run-context.mjs';
import { DATABASE_PARAMETERS } from './stack-contract.mjs';

const execute = promisify(execFile);
const IMAGES = ['web', 'ingress', 'api', 'api-migrate', 'observability-config'];
const LOAD_ADDRESSES = 128;
const OPERATOR_CHECK_MAX_AGE_MS = 60 * 60 * 1000;
const REFUSED = new Set(['EHOSTUNREACH', 'EACCES', 'EPERM', 'ENETUNREACH', 'ECONNREFUSED']);

/** 같은 image인지 보는 값. registry digest는 docker save/load를 지나면 남지 않아 layer와 실행 설정으로 본다. */
export const imageFingerprint = (image) =>
  JSON.stringify([
    image.Architecture,
    image.RootFS?.Layers,
    // Docker 판마다 정하지 않은 값을 빈 글자로 적거나 적지 않는다.
    ...['Entrypoint', 'Cmd', 'Env', 'User', 'WorkingDir'].map((key) => image.Config?.[key] || null),
  ]);

const onOff = (value) => ({ on: '1', off: '0' })[value] ?? String(value).replace(/\s/gu, '');
/** RDS가 정한 library 앞뒤에 스스로 붙이는 것. */
const RDS_LIBRARIES = ['rdsutils', 'rds_casts'];
/** RDS가 붙인 library만 빼고 순서까지 대조한다. */
export const parameterValue = (name, value) =>
  name === 'shared_preload_libraries'
    ? onOff(value)
        .split(',')
        .filter((library) => !RDS_LIBRARIES.includes(library))
        .join(',')
    : onOff(value);

/**
 * 모은 값으로 항목마다 통과 여부를 낸다. 값이 없으면(undefined) 그 항목은 실패다.
 * @returns {{ check: string, ok: boolean, detail: string }[]}
 */
export function judgePreflight(seen, now = Date.now()) {
  const results = [];
  const judge = (check, ok, detail = '') =>
    results.push({ check, ok: ok === true, detail: ok === true ? '' : detail });

  // 1·2. 막힘은 같은 때 다른 사용자로는 연결될 때만 막힘으로 읽는다.
  for (const place of ['public', 'private']) {
    const [blocked, control] = [
      seen.k6?.[`production-${place}`],
      seen.control?.[`production-${place}`],
    ];
    judge(
      `production-${place}-control`,
      control === 'connected',
      `control connection: ${control ?? 'not read'}`,
    );
    judge(
      `production-${place}-blocked`,
      control === 'connected' && REFUSED.has(blocked),
      `k6 user: ${blocked ?? 'not read'}, control: ${control ?? 'not read'}`,
    );
  }
  // 3. 부하가 갈 곳에는 연결된다.
  for (const place of ['reference-ingress', 'mail-reader'])
    judge(
      `${place}-reachable`,
      seen.k6?.[place] === 'connected',
      `k6 user: ${seen.k6?.[place] ?? 'not read'}`,
    );
  // 4. 막힌 두 연결을 규칙이 셌다.
  const k6Rejected = difference(seen.k6Counter);
  judge('k6-counter', k6Rejected >= 2, `counted ${k6Rejected ?? 'nothing readable'}`);

  // 이름은 운영과 같으므로 회차 id로 대상을 확인한다.
  judge(
    'reference-identity',
    Boolean(seen.runId) && seen.reader?.runId === seen.runId,
    'run id differs or not read',
  );
  const peers = new Set(seen.peers ?? []);
  judge(
    'load-addresses',
    peers.size === LOAD_ADDRESSES,
    `${peers.size} of ${LOAD_ADDRESSES} addresses arrive unchanged`,
  );

  // 메일은 가짜 서버로만 간다.
  const mail = seen.mailConfig ?? [];
  judge(
    'mail-config',
    mail.length > 0 && mail.every((line) => / result=ok\b/u.test(line)),
    `${mail.length} lines, some not ok`,
  );
  const rejected = difference(seen.containerCounter);
  judge(
    'real-ses-blocked',
    REFUSED.has(seen.realSes) && rejected >= 1,
    `connection: ${seen.realSes ?? 'not read'}, counted ${rejected ?? 'nothing readable'}`,
  );

  // 운영과 같은 image, 한도, 설정
  for (const name of IMAGES) {
    const [wanted, actual] = [seen.images?.wanted?.[name], seen.images?.actual?.[name]];
    judge(
      `image-${name}`,
      Boolean(wanted) && wanted === actual,
      wanted && actual ? 'differs' : 'not read',
    );
  }
  judge('running-containers', ...containerJudgement(seen));
  const parameters = Object.entries(DATABASE_PARAMETERS)
    .filter(([name, value]) => parameterValue(name, seen.databaseParameters?.[name]) !== value)
    .map(([name]) => name);
  if (onOff(seen.databaseParameters?.['rds.force_ssl']) !== '1') parameters.push('rds.force_ssl');
  judge(
    'database-parameters',
    parameters.length === 0,
    `differs or not read: ${parameters.join(', ')}`,
  );

  judge(
    'reference-ssh-key',
    Boolean(seen.runKey) &&
      seen.authorizedKeys?.length === 1 &&
      seen.authorizedKeys[0] === seen.runKey,
    `${seen.authorizedKeys?.length ?? 'no'} keys, or not the run key`,
  );
  judge('operator-check', ...operatorJudgement(seen, now));
  return results;
}

const difference = (counter) =>
  Number.isInteger(counter?.before) && Number.isInteger(counter?.after)
    ? counter.after - counter.before
    : undefined;

const RUN_IMAGE = /^dormduri-load-test\/(.+):run$/u;

/** 이름은 tag라 새 image로 옮겨 갈 수 있다. 우리 image는 container가 실제로 도는 id까지 본다. */
const runsImage = (container, image, imageIds) => {
  const name = RUN_IMAGE.exec(image ?? '')?.[1];
  return (
    Boolean(image) &&
    container.Config?.Image === image &&
    (!name || (Boolean(imageIds?.[name]) && container.Image === imageIds[name]))
  );
};

function containerJudgement({ productionConfig, containers, imageIds }) {
  const services = productionConfig?.services;
  if (!services || !containers?.length) return [false, 'not read'];
  const problems = [];
  const running = Object.fromEntries(
    containers.map((container) => [
      container.Config?.Labels?.['com.docker.compose.service'],
      container,
    ]),
  );
  for (const [name, service] of Object.entries(services)) {
    const container = running[name];
    if (!container) {
      problems.push(`${name} is not running`);
      continue;
    }
    if (!runsImage(container, service.image, imageIds)) problems.push(`${name} image`);
    const limit = Number(service.deploy?.resources?.limits?.memory ?? 0);
    if (!limit || container.HostConfig?.Memory !== limit) problems.push(`${name} memory`);
    const environment = new Map(
      (container.Config?.Env ?? []).map((line) => [
        line.slice(0, line.indexOf('=')),
        line.slice(line.indexOf('=') + 1),
      ]),
    );
    for (const [key, value] of Object.entries(service.environment ?? {})) {
      const expected =
        name === 'api' && Object.hasOwn(ALLOWED_API_ENVIRONMENT, key)
          ? ALLOWED_API_ENVIRONMENT[key]
          : value;
      if (environment.get(key) !== String(expected)) problems.push(`${name} ${key}`);
    }
  }
  if (!running['mail-sink']) problems.push('mail-sink is not running');
  else if (!runsImage(running['mail-sink'], services.api?.image, imageIds))
    problems.push('mail-sink image');
  return [problems.length === 0, problems.join(', ')];
}

/** account-checks.mjs before-run이 운영자 자리에서 낸 한 줄. 공인 port와 운영 DB 값은 부하 host에서 볼 수 없다. */
function operatorJudgement({ operatorCheck, runId }, now) {
  const match = /^OPERATOR_CHECK run=(\S+) at=(\S+) ports=closed production=same$/u.exec(
    operatorCheck ?? '',
  );
  if (!match) return [false, 'the line is missing or not a pass'];
  if (match[1] !== runId) return [false, 'the line is for another run'];
  const age = now - Date.parse(match[2]);
  return [age >= 0 && age <= OPERATOR_CHECK_MAX_AGE_MS, 'the line is older than an hour'];
}

/** 연결만 열고 닫는다. 결과는 'connected', 'timeout' 또는 오류 code다. */
function tryConnect({ host, port }) {
  return new Promise((done) => {
    const socket = connect({ host, port });
    const finish = (result) => {
      socket.destroy();
      done(result);
    };
    socket.setTimeout(5_000, () => finish('timeout'));
    socket.on('connect', () => finish('connected'));
    socket.on('error', (error) => finish(error.code ?? 'error'));
  });
}

function readerRequest({ host, token, localAddress }) {
  return new Promise((done, reject) => {
    const request = get(
      {
        host,
        port: 8026,
        path: '/v1/run',
        localAddress,
        timeout: 5_000,
        headers: { authorization: `Bearer ${token}` },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8').on('data', (chunk) => (text += chunk));
        response.on('end', () =>
          response.statusCode === 200 ? done(JSON.parse(text)) : reject(new Error('refused')),
        );
      },
    );
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}

export function expandRanges(text) {
  return text
    .trim()
    .split(',')
    .flatMap((range) => {
      const [first, last] = range.split('-').map((address) => address.split('.').map(Number));
      return Array.from({ length: last[3] - first[3] + 1 }, (_, index) =>
        [...first.slice(0, 3), first[3] + index].join('.'),
      );
    });
}

// 다른 사용자로 다시 부르는 몫. 대상과 token은 표준 입력으로만 받는다.
async function probe() {
  const { targets, reader, addresses } = JSON.parse(readFileSync(0, 'utf8'));
  const connections = {};
  for (const [name, target] of Object.entries(targets))
    connections[name] = await tryConnect(target);
  const seen = [];
  for (const localAddress of addresses ?? []) {
    // 온 주소가 보낸 주소와 같을 때만 센다. NAT가 바꾸면 ingress의 주소별 제한이 한 주소로 몰린다.
    const { peer } = await readerRequest({ ...reader, localAddress }).catch(() => ({}));
    if (peer === localAddress) seen.push(peer);
  }
  process.stdout.write(
    JSON.stringify({
      connections,
      peers: seen,
      run: reader ? await readerRequest(reader).catch(() => null) : null,
    }),
  );
}

async function probeAs(user, input) {
  const child = execute(
    'runuser',
    ['-u', user, '--', process.execPath, fileURLToPath(import.meta.url), '--probe'],
    {
      timeout: 120_000,
    },
  );
  child.child.stdin.end(JSON.stringify(input));
  return JSON.parse((await child).stdout);
}

const counterPackets = (text) =>
  JSON.parse(text).nftables.find((entry) => entry.counter)?.counter.packets;
const localCounter = async () =>
  counterPackets(
    (await execute('nft', ['-j', 'list', 'counter', 'inet', 'dormduri_load_test', 'k6_rejected']))
      .stdout,
  );

/** 같은 계정으로 TLS는 붙고 평문은 그 이유로 거절될 때만 'on'이다. 다른 실패는 읽지 못한 것이다. */
export function forcedTls({ tls, plain }) {
  if (tls !== 'connected') return undefined;
  return { 'no-encryption': 'on', connected: 'off' }[plain];
}

export async function databaseParameters(run) {
  const names = Object.keys(DATABASE_PARAMETERS)
    .map((name) => `'${name}'`)
    .join(',');
  const psql = (statement, more) =>
    execute('psql', ['-X', '-At', '-F', '\t', '-c', statement], {
      env: { ...process.env, ...databaseEnvironment(run), ...more },
    });
  const { stdout } = await psql(`SELECT name, setting FROM pg_settings WHERE name IN (${names})`);
  // rds.force_ssl은 DB 안에서 이름으로 읽히지 않는다. 평문 연결이 거절되는지로 본다.
  const plain = await psql('SELECT 1', { PGSSLMODE: 'disable' }).then(
    () => 'connected',
    ({ stderr }) =>
      /no pg_hba\.conf entry.*no encryption/su.test(stderr) ? 'no-encryption' : 'other',
  );
  return {
    ...Object.fromEntries(
      stdout
        .trim()
        .split('\n')
        .map((line) => line.split('\t')),
    ),
    'rds.force_ssl': forcedTls({ tls: 'connected', plain }),
  };
}

export const databaseEnvironment = (run) => ({
  PGHOST: run.LOAD_TEST_DATABASE_HOST,
  PGDATABASE: 'dormduri',
  PGUSER: 'dormduri_load_sampler',
  PGPASSWORD: readFileSync(`${INPUTS}/sampler-password`, 'utf8').trim(),
  PGSSLMODE: 'verify-full',
  PGSSLROOTCERT: `${LOAD_HOST_ROOT}/rds-ca.pem`,
  PGCONNECT_TIMEOUT: '10',
});

const byImage = (images, nameOf) =>
  Object.fromEntries(images.map((image) => [nameOf(image), imageFingerprint(image)]));
const runImageName = (image) =>
  image.RepoTags?.find((tag) => tag.startsWith('dormduri-load-test/'))?.slice(19, -4);

async function collect(run) {
  const reference = run.LOAD_TEST_REFERENCE_ADDRESS;
  const token = readFileSync(`${INPUTS}/reference/mail-sink/token`, 'utf8').trim();
  const production = {
    'production-public': { host: process.env.LOAD_TEST_PRODUCTION_PUBLIC_ADDRESS, port: 443 },
    'production-private': { host: process.env.LOAD_TEST_PRODUCTION_PRIVATE_ADDRESS, port: 443 },
  };
  for (const { host } of Object.values(production))
    if (!host) throw new Error('production addresses are required');

  const seen = { runId: run.LOAD_TEST_RUN_ID, operatorCheck: process.env.OPERATOR_CHECK };
  // 한 항목을 읽지 못해도 나머지를 본다. 읽지 못한 항목은 judgePreflight가 실패로 낸다.
  const read = async (key, work) => {
    try {
      seen[key] = await work();
    } catch {
      seen[key] = undefined;
    }
  };
  const before = await localCounter().catch(() => undefined);
  await read('k6', async () => {
    const result = await probeAs('dormduri-k6', {
      targets: {
        ...production,
        'reference-ingress': { host: reference, port: 443 },
        'mail-reader': { host: reference, port: 8026 },
      },
    });
    return result.connections;
  });
  seen.k6Counter = { before, after: await localCounter().catch(() => undefined) };
  await read('control', async () => (await probeAs('nobody', { targets: production })).connections);
  await read('reader', () => readerRequest({ host: reference, token }));
  await read('peers', async () => {
    const addresses = expandRanges(readFileSync(`${LOAD_HOST_ROOT}/local-ips`, 'utf8'));
    return (
      await probeAs('dormduri-k6', { targets: {}, reader: { host: reference, token }, addresses })
    ).peers;
  });

  await read('mailConfig', async () =>
    (await referenceCommand(run, 'mail-config')).split('\n').filter(Boolean),
  );
  const containerBefore = await referenceCommand(run, 'counter')
    .then(counterPackets)
    .catch(() => undefined);
  await read('realSes', async () => (await referenceCommand(run, 'real-ses')).trim());
  const containerAfter = await referenceCommand(run, 'counter')
    .then(counterPackets)
    .catch(() => undefined);
  seen.containerCounter = { before: containerBefore, after: containerAfter };

  await read('images', async () => {
    const local = await execute(
      'docker',
      ['image', 'inspect', ...IMAGES.map((name) => `dormduri-load-test/${name}:run`)],
      {
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    // 이 host의 image가 선언한 digest로 받은 것인지 먼저 본다.
    const wanted = JSON.parse(local.stdout).filter((image) => {
      const digest =
        run[`LOAD_TEST_${runImageName(image).toUpperCase().replaceAll('-', '_')}_DIGEST`];
      return image.RepoDigests?.some((reference_) => reference_.endsWith(`@${digest}`));
    });
    const actual = JSON.parse(await referenceCommand(run, 'images'));
    seen.imageIds = Object.fromEntries(actual.map((image) => [runImageName(image), image.Id]));
    return { wanted: byImage(wanted, runImageName), actual: byImage(actual, runImageName) };
  });
  await read('productionConfig', async () =>
    JSON.parse(await referenceCommand(run, 'production-config')),
  );
  await read('containers', async () => JSON.parse(await referenceCommand(run, 'containers')));
  await read('databaseParameters', () => databaseParameters(run));
  await read('authorizedKeys', async () =>
    (await referenceCommand(run, 'authorized-keys'))
      .split('\n')
      .filter((line) => line.trim() && !line.startsWith('#'))
      .map((line) => line.split(' ').slice(0, 2).join(' ')),
  );
  await read('runKey', async () => {
    const { stdout } = await execute('ssh-keygen', ['-y', '-f', `${INPUTS}/ssh/id_ed25519`]);
    return stdout.trim().split(' ').slice(0, 2).join(' ');
  });
  return seen;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--probe') await probe();
  else {
    const results = judgePreflight(await collect(readRunEnvironment()));
    for (const { check, ok, detail } of results)
      process.stdout.write(`${ok ? 'pass' : 'FAIL'} ${check}${detail ? ` (${detail})` : ''}\n`);
    const failed = results.filter(({ ok }) => !ok).length;
    process.stdout.write(
      failed
        ? `PREFLIGHT failed ${failed} of ${results.length}. Do not start.\n`
        : `PREFLIGHT passed ${results.length}\n`,
    );
    process.exitCode = failed ? 1 : 0;
  }
}
