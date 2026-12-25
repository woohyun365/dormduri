import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test, vi } from 'vitest';

import { ALLOWED_API_ENVIRONMENT } from './compose-contract.mjs';
import {
  expandRanges,
  forcedTls,
  imageFingerprint,
  judgePreflight,
  parameterValue,
} from './preflight.mjs';
import { DATABASE_PARAMETERS } from './stack-contract.mjs';

const NOW = Date.parse('2026-12-21T03:00:00Z');
const IMAGES = ['web', 'ingress', 'api', 'api-migrate', 'observability-config'];
const container = (service, memory, environment = {}, image = service) => ({
  Image: `sha256:${image}`,
  Config: {
    Image: `dormduri-load-test/${image}:run`,
    Labels: { 'com.docker.compose.service': service },
    Env: Object.entries(environment).map(([key, value]) => `${key}=${value}`),
  },
  HostConfig: { Memory: memory },
});
const service = (image, memory, environment) => ({
  image: `dormduri-load-test/${image}:run`,
  environment,
  deploy: { resources: { limits: { memory: String(memory) } } },
});

const passing = () => ({
  runId: 'run001',
  operatorCheck:
    'OPERATOR_CHECK run=run001 at=2026-12-21T02:30:00.000Z ports=closed production=same',
  k6: {
    'production-public': 'EHOSTUNREACH',
    'production-private': 'EHOSTUNREACH',
    'reference-ingress': 'connected',
    'mail-reader': 'connected',
  },
  control: { 'production-public': 'connected', 'production-private': 'connected' },
  k6Counter: { before: 4, after: 6 },
  reader: { runId: 'run001' },
  peers: Array.from({ length: 128 }, (_, index) => `a${index}`),
  mailConfig: ['MAIL_CONFIG check=credentials result=ok', 'MAIL_CONFIG check=account result=ok'],
  realSes: 'EHOSTUNREACH',
  containerCounter: { before: 0, after: 1 },
  images: {
    wanted: Object.fromEntries(IMAGES.map((name) => [name, name])),
    actual: Object.fromEntries(IMAGES.map((name) => [name, name])),
  },
  imageIds: Object.fromEntries(IMAGES.map((name) => [name, `sha256:${name}`])),
  productionConfig: {
    services: {
      api: service('api', 1408, { AUTH_SIGNUP_MODE: 'allowlist', AUTH_LOGIN_BURST_LIMIT: '30' }),
      web: service('web', 320, { PORT: '3000' }),
      prometheus: { ...service('', 128, {}), image: 'prom/prometheus:v3@sha256:p' },
    },
  },
  containers: [
    container('api', 1408, { ...ALLOWED_API_ENVIRONMENT, AUTH_LOGIN_BURST_LIMIT: '30' }),
    container('web', 320, { PORT: '3000' }),
    {
      Image: 'sha256:other',
      Config: {
        Image: 'prom/prometheus:v3@sha256:p',
        Labels: { 'com.docker.compose.service': 'prometheus' },
      },
      HostConfig: { Memory: 128 },
    },
    container('mail-sink', 128, {}, 'api'),
  ],
  databaseParameters: {
    ...DATABASE_PARAMETERS,
    log_lock_waits: 'on',
    shared_preload_libraries: 'rdsutils,pg_stat_statements,pgaudit',
    'pgaudit.log_relation': 'off',
    'rds.force_ssl': 'on',
  },
  runKey: 'ssh-ed25519 KEY',
  authorizedKeys: ['ssh-ed25519 KEY'],
});
const failuresAfter = (change) => {
  const seen = passing();
  change(seen);
  return judgePreflight(seen, NOW)
    .filter(({ ok }) => !ok)
    .map(({ check }) => check);
};

test('every item passes only when all values match', () => {
  assert.deepEqual(
    failuresAfter(() => {}),
    [],
  );
});

test('nothing readable means nothing passes', () => {
  assert.equal(
    judgePreflight({}, NOW).some(({ ok }) => ok),
    false,
  );
});

test.each([
  // 대조 연결이 안 되면 막힌 것이 규칙 때문인지 알 수 없다.
  [
    'control fails',
    (seen) => (seen.control['production-public'] = 'timeout'),
    ['production-public-control', 'production-public-blocked'],
  ],
  [
    'only the private address is open',
    (seen) => (seen.k6['production-private'] = 'connected'),
    ['production-private-blocked'],
  ],
  [
    'a timeout is not a refusal',
    (seen) => (seen.k6['production-public'] = 'timeout'),
    ['production-public-blocked'],
  ],
  ['the counter does not move', (seen) => (seen.k6Counter.after = 4), ['k6-counter']],
  ['the counter moves once', (seen) => (seen.k6Counter.after = 5), ['k6-counter']],
  [
    'the target is unreachable',
    (seen) => (seen.k6['reference-ingress'] = 'ECONNREFUSED'),
    ['reference-ingress-reachable'],
  ],
  ['another run answers', (seen) => (seen.reader.runId = 'run002'), ['reference-identity']],
  ['one load address is translated', (seen) => (seen.peers[0] = seen.peers[1]), ['load-addresses']],
  [
    'a mail check is not ok',
    (seen) => seen.mailConfig.push('MAIL_CONFIG check=identity result=failed'),
    ['mail-config'],
  ],
  ['no mail check line', (seen) => (seen.mailConfig = []), ['mail-config']],
  ['real SES is reachable', (seen) => (seen.realSes = 'connected'), ['real-ses-blocked']],
  ['the name lookup failed', (seen) => (seen.realSes = 'EAI_AGAIN'), ['real-ses-blocked']],
  [
    'the container counter does not move',
    (seen) => (seen.containerCounter.after = 0),
    ['real-ses-blocked'],
  ],
  ['an image differs', (seen) => (seen.images.actual.api = 'other'), ['image-api']],
  ['an image was not pulled by its digest', (seen) => delete seen.images.wanted.web, ['image-web']],
  [
    'a memory limit differs',
    (seen) => (seen.containers[0].HostConfig.Memory = 0),
    ['running-containers'],
  ],
  [
    'a login limit differs',
    (seen) =>
      (seen.containers[0].Config.Env = seen.containers[0].Config.Env.map((line) =>
        line.replace('=30', '=300'),
      )),
    ['running-containers'],
  ],
  [
    'the host compose declares no memory limit',
    (seen) => delete seen.productionConfig.services.web.deploy,
    ['running-containers'],
  ],
  ['the mail sink is not running', (seen) => seen.containers.pop(), ['running-containers']],
  ['a service is missing', (seen) => seen.containers.splice(1, 1), ['running-containers']],
  [
    'a database parameter differs',
    (seen) => (seen.databaseParameters['pgaudit.log'] = 'none'),
    ['database-parameters'],
  ],
  [
    'a preloaded library is missing',
    (seen) => (seen.databaseParameters.shared_preload_libraries = 'rdsutils,pg_stat_statements'),
    ['database-parameters'],
  ],
  [
    'another library is preloaded',
    (seen) =>
      (seen.databaseParameters.shared_preload_libraries = 'pg_stat_statements,pgaudit,pg_tle'),
    ['database-parameters'],
  ],
  [
    // tag는 새 image로 옮겨 갔는데 옛 container가 계속 도는 경우다.
    'a container still runs the image the tag used to name',
    (seen) => (seen.containers[0].Image = 'sha256:old'),
    ['running-containers'],
  ],
  [
    'the mail sink runs another image',
    (seen) => (seen.containers.at(-1).Image = 'sha256:old'),
    ['running-containers'],
  ],
  [
    'an observability container runs another image',
    (seen) => (seen.containers[2].Config.Image = 'prom/prometheus:v2@sha256:q'),
    ['running-containers'],
  ],
  ['the image ids were not read', (seen) => delete seen.imageIds, ['running-containers']],
  [
    'the database does not force TLS',
    (seen) => (seen.databaseParameters['rds.force_ssl'] = 'off'),
    ['database-parameters'],
  ],
  [
    'a second SSH key is present',
    (seen) => seen.authorizedKeys.push('ssh-rsa DEFAULT'),
    ['reference-ssh-key'],
  ],
  ['the operator check is missing', (seen) => delete seen.operatorCheck, ['operator-check']],
  [
    'the operator check is old',
    (seen) => (seen.operatorCheck = seen.operatorCheck.replace('T02:30', 'T01:30')),
    ['operator-check'],
  ],
  [
    'the operator check is from the future',
    (seen) => (seen.operatorCheck = seen.operatorCheck.replace('T02:30', 'T23:30')),
    ['operator-check'],
  ],
  [
    'the operator check is for another run',
    (seen) => (seen.operatorCheck = seen.operatorCheck.replace('run001', 'run002')),
    ['operator-check'],
  ],
])('%s', (_, change, expected) => {
  assert.deepEqual(failuresAfter(change), expected);
});

// 실제 RDS 18.6이 보여 준 값이다. RDS가 정한 library 앞뒤에 자기 것을 붙인다.
test('the libraries RDS adds by itself are not a difference', () => {
  const seen = passing();
  seen.databaseParameters.shared_preload_libraries =
    'rdsutils,pg_stat_statements,pgaudit,rds_casts';
  assert.deepEqual(
    judgePreflight(seen, NOW).filter(({ ok }) => !ok),
    [],
  );
  assert.equal(
    parameterValue('shared_preload_libraries', 'rdsutils,pgaudit,pg_stat_statements,rds_casts'),
    'pgaudit,pg_stat_statements',
  );
});

test.each([
  ['TLS connects and plain text is refused for it', 'connected', 'no-encryption', 'on'],
  ['plain text connects', 'connected', 'connected', 'off'],
  // 다른 이유로 실패한 연결은 TLS를 강제한다는 근거가 아니다.
  ['plain text fails for another reason', 'connected', 'other', undefined],
  ['TLS does not connect either', 'other', 'no-encryption', undefined],
])('forced TLS is read from connections: %s', (_, tls, plain, expected) => {
  assert.equal(forcedTls({ tls, plain }), expected);
});

// 평문이 아닌 연결은 값을 주고, 평문 연결은 정한 대로 끝난다.
const FAKE_PSQL = `#!/bin/sh
if [ "$PGSSLMODE" != disable ]; then printf 'max_connections\\t79\\n'; exit 0; fi
[ -z "$FAKE_PLAIN_ERROR" ] && exit 0
printf '%s\\n' "$FAKE_PLAIN_ERROR" >&2
exit 2
`;

test.each([
  [
    'refused for being plain',
    'FATAL:  no pg_hba.conf entry for host "x", user "u", database "d", no encryption',
    'on',
  ],
  ['accepted', '', 'off'],
  ['lost on the way', 'connection to server failed: timeout expired', undefined],
  // TLS로 붙어도 계정이 허용되지 않으면 나는 오류다.
  ['refused for the user', 'FATAL:  no pg_hba.conf entry for host "x", SSL encryption', undefined],
])('a plain connection %s decides forced TLS', async (_, error, expected) => {
  const root = mkdtempSync(join(tmpdir(), 'load-test-parameters-'));
  try {
    mkdirSync(join(root, 'inputs'));
    writeFileSync(join(root, 'inputs/sampler-password'), 'x\n');
    writeFileSync(join(root, 'psql'), FAKE_PSQL, { mode: 0o755 });
    vi.stubEnv('LOAD_TEST_ROOT', root);
    vi.stubEnv('PATH', `${root}${delimiter}${process.env.PATH}`);
    vi.stubEnv('FAKE_PLAIN_ERROR', error);
    vi.resetModules();
    const { databaseParameters } = await import('./preflight.mjs');
    assert.deepEqual(await databaseParameters({ LOAD_TEST_DATABASE_HOST: 'x' }), {
      max_connections: '79',
      'rds.force_ssl': expected,
    });
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true });
  }
});

test('a failure line names no address', () => {
  const seen = passing();
  seen.peers = [];
  seen.authorizedKeys = [];
  for (const { detail } of judgePreflight(seen, NOW))
    assert.equal(/\d+\.\d+\.\d+/u.test(detail), false);
});

test('eight prefixes give 128 addresses', () => {
  const text = Array.from(
    { length: 8 },
    (_, index) => `10.0.0.${index * 16}-10.0.0.${index * 16 + 15}`,
  ).join(',');
  const addresses = expandRanges(`${text}\n`);
  assert.equal(new Set(addresses).size, 128);
  assert.equal(addresses.at(-1), '10.0.0.127');
});

test('the image fingerprint covers layers and the run settings', () => {
  const image = {
    Architecture: 'amd64',
    RootFS: { Layers: ['a'] },
    Config: { Cmd: ['x'], Env: ['A=1'] },
  };
  assert.equal(imageFingerprint(image), imageFingerprint(structuredClone(image)));
  assert.notEqual(
    imageFingerprint(image),
    imageFingerprint({ ...image, RootFS: { Layers: ['b'] } }),
  );
  assert.notEqual(
    imageFingerprint(image),
    imageFingerprint({ ...image, Config: { ...image.Config, Env: ['A=2'] } }),
  );
});

// Docker 판마다 정하지 않은 사용자를 빈 글자로 적거나 아예 적지 않는다.
test('an unset run setting is the same however Docker writes it', () => {
  const image = { Architecture: 'amd64', RootFS: { Layers: ['a'] }, Config: { Env: ['A=1'] } };
  const withUser = (User) => imageFingerprint({ ...image, Config: { ...image.Config, User } });
  assert.equal(withUser(''), imageFingerprint(image));
  assert.notEqual(withUser('0'), imageFingerprint(image));
  assert.notEqual(withUser('10001'), withUser(''));
});
