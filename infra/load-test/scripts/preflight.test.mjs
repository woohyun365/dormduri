import assert from 'node:assert/strict';
import { test } from 'vitest';

import { ALLOWED_API_ENVIRONMENT } from './compose-contract.mjs';
import { expandRanges, imageFingerprint, judgePreflight } from './preflight.mjs';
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
