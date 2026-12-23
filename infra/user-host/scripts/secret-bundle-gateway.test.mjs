// 관측 secret 설치기(infra/user-host/api/ssm/secret_bundle.py `observability`)가 수신 gateway 접근 include를 쓰는 규칙
// (backoffice-foundation D-BF15): 선택 key 둘이 함께 있으면 그 사설 /32와 Bearer token만 받고, 둘 다 없으면 모두 거부하고, 하나만
// 있거나 값이 nginx 설정을 바꿀 수 있는 모양이면 묶음 전체를 거부한다(파일을 남기지 않는다).
// 같은 설치기의 운영 webhook 파일(backoffice-operations-foundation D-BOF6, Owner BO-PR3-Q1): 선택 key SLACK_OPERATIONS_WEBHOOK_URL이
// 있으면 그 값을, 없으면 SLACK_ALERT_WEBHOOK_URL 값을 slack-operations-webhook-url(0400)로 쓰고, 값이 비었거나 문자열이 아니면 묶음
// 전체를 거부한다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

// Every test starts Python, several of them more than once, which can pass the default 5 s on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const script = resolve(repoRoot, 'infra/user-host/api/ssm/secret_bundle.py');
const contract = resolve(repoRoot, 'apps/api/docker/secret-mount.contract.json');
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEF0123456789_-';
const base = {
  GRAFANA_ADMIN_PASSWORD: 'fixture-grafana',
  SLACK_ALERT_WEBHOOK_URL: 'https://hooks.slack.invalid/x',
};

function install(bundle) {
  const directory = mkdtempSync(join(tmpdir(), 'secret-bundle-gateway-'));
  try {
    const result = spawnSync('python3', ['-I', script, 'observability', contract, directory], {
      input: JSON.stringify(bundle),
      encoding: 'utf8',
    });
    const files = readdirSync(directory).sort();
    const access = files.includes('gateway-access.conf')
      ? readFileSync(join(directory, 'gateway-access.conf'), 'utf8')
      : null;
    return { status: result.status, stderr: result.stderr, files, access };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('without the backoffice keys the gateway include denies every sender and token', () => {
  const { status, files, access } = install(base);
  assert.equal(status, 0);
  assert.deepEqual(files, [
    'gateway-access.conf',
    'grafana-admin-password',
    'slack-operations-webhook-url',
    'slack-webhook-url',
  ]);
  assert.match(access, /^geo \$dormduri_backoffice_peer \{\n {2}default 0;\n\}$/mu);
  assert.match(
    access,
    /^map \$http_authorization \$dormduri_backoffice_token \{\n {2}default 0;\n\}$/mu,
  );
  assert.doesNotMatch(access, / 1;/u);
});

test('with both keys the include allows only that private /32 and a case-sensitive Bearer token', () => {
  const { status, access } = install({
    ...base,
    BACKOFFICE_HOST_PRIVATE_IP: '172.26.0.10',
    BACKOFFICE_INGEST_TOKEN: TOKEN,
  });
  assert.equal(status, 0);
  assert.match(access, /^ {2}172\.26\.0\.10\/32 1;$/mu);
  assert.ok(access.includes(`  "~^Bearer ${TOKEN}$" 1;\n`));
  assert.equal((access.match(/ 1;/gu) ?? []).length, 2);
});

test('one key alone, a public or malformed address, or a token that could change the config refuses the bundle', () => {
  for (const extra of [
    { BACKOFFICE_INGEST_TOKEN: TOKEN },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.5' },
    { BACKOFFICE_HOST_PRIVATE_IP: '8.8.8.8', BACKOFFICE_INGEST_TOKEN: TOKEN },
    { BACKOFFICE_HOST_PRIVATE_IP: '127.0.0.1', BACKOFFICE_INGEST_TOKEN: TOKEN },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.0/8', BACKOFFICE_INGEST_TOKEN: TOKEN },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.5; allow all', BACKOFFICE_INGEST_TOKEN: TOKEN },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.5', BACKOFFICE_INGEST_TOKEN: 'short' },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.5', BACKOFFICE_INGEST_TOKEN: `${TOKEN}" 1; default 1;` },
    { BACKOFFICE_HOST_PRIVATE_IP: '10.0.0.5', BACKOFFICE_INGEST_TOKEN: `${TOKEN}\n` },
    { OTHER_KEY: 'x' },
  ]) {
    const { status, files } = install({ ...base, ...extra });
    assert.equal(status, 65, JSON.stringify(extra));
    assert.deepEqual(files, [], 'a refused bundle leaves no file');
  }
});

const ALERT = 'https://hooks.slack.invalid/alerts';
const OPERATIONS = 'https://hooks.slack.invalid/operations';
const webhookBase = { GRAFANA_ADMIN_PASSWORD: 'fixture-grafana', SLACK_ALERT_WEBHOOK_URL: ALERT };

function installFiles(bundle) {
  const directory = mkdtempSync(join(tmpdir(), 'secret-bundle-webhook-'));
  try {
    const result = spawnSync('python3', ['-I', script, 'observability', contract, directory], {
      input: JSON.stringify(bundle),
      encoding: 'utf8',
    });
    const files = Object.fromEntries(
      readdirSync(directory).map((name) => {
        const path = join(directory, name);
        return [name, { value: readFileSync(path, 'utf8'), mode: statSync(path).mode & 0o777 }];
      }),
    );
    return { status: result.status, stderr: result.stderr, files };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('without the operations key the operations webhook file holds the alert webhook', () => {
  const { status, files } = installFiles(webhookBase);
  assert.equal(status, 0);
  assert.deepEqual(files['slack-operations-webhook-url'], { value: ALERT, mode: 0o400 });
  assert.equal(files['slack-webhook-url'].value, ALERT);
});

test('with the operations key each webhook file holds its own value', () => {
  const { status, files } = installFiles({
    ...webhookBase,
    SLACK_OPERATIONS_WEBHOOK_URL: OPERATIONS,
  });
  assert.equal(status, 0);
  assert.deepEqual(files['slack-operations-webhook-url'], { value: OPERATIONS, mode: 0o400 });
  assert.equal(files['slack-webhook-url'].value, ALERT);
});

test('a blank or non-string operations value, or an operations key without the alert key, refuses the bundle', () => {
  for (const bundle of [
    { ...webhookBase, SLACK_OPERATIONS_WEBHOOK_URL: '' },
    { ...webhookBase, SLACK_OPERATIONS_WEBHOOK_URL: ' ' },
    { ...webhookBase, SLACK_OPERATIONS_WEBHOOK_URL: 1 },
    { GRAFANA_ADMIN_PASSWORD: 'fixture-grafana', SLACK_OPERATIONS_WEBHOOK_URL: OPERATIONS },
  ]) {
    const { status, files } = installFiles(bundle);
    assert.equal(status, 65, JSON.stringify(bundle));
    assert.deepEqual(Object.keys(files), [], 'a refused bundle leaves no file');
  }
});
