// 관측 secret 설치기(infra/user-host/api/ssm/secret_bundle.py `observability`)의 운영 webhook 파일: 관측 묶음의 선택 key
// SLACK_OPERATIONS_WEBHOOK_URL이 있으면 그 값을, 없으면 SLACK_ALERT_WEBHOOK_URL 값을 slack-operations-webhook-url(0400)로 쓴다. 값이
// 비었거나 문자열이 아니면 묶음 전체를 거부하고 파일을 남기지 않는다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const script = resolve(repoRoot, 'infra/user-host/api/ssm/secret_bundle.py');
const contract = resolve(repoRoot, 'apps/api/docker/secret-mount.contract.json');
const ALERT = 'https://hooks.slack.invalid/alerts';
const OPERATIONS = 'https://hooks.slack.invalid/operations';
const base = { GRAFANA_ADMIN_PASSWORD: 'fixture-grafana', SLACK_ALERT_WEBHOOK_URL: ALERT };

function install(bundle) {
  const directory = mkdtempSync(join(tmpdir(), 'secret-bundle-observability-'));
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
  const { status, files } = install(base);
  assert.equal(status, 0);
  assert.deepEqual(files['slack-operations-webhook-url'], { value: ALERT, mode: 0o400 });
  assert.equal(files['slack-webhook-url'].value, ALERT);
});

test('with the operations key each webhook file holds its own value', () => {
  const { status, files } = install({ ...base, SLACK_OPERATIONS_WEBHOOK_URL: OPERATIONS });
  assert.equal(status, 0);
  assert.deepEqual(files['slack-operations-webhook-url'], { value: OPERATIONS, mode: 0o400 });
  assert.equal(files['slack-webhook-url'].value, ALERT);
});

test('a blank or non-string operations value, or an operations key without the alert key, refuses the bundle', () => {
  for (const bundle of [
    { ...base, SLACK_OPERATIONS_WEBHOOK_URL: '' },
    { ...base, SLACK_OPERATIONS_WEBHOOK_URL: ' ' },
    { ...base, SLACK_OPERATIONS_WEBHOOK_URL: 1 },
    { GRAFANA_ADMIN_PASSWORD: 'fixture-grafana', SLACK_OPERATIONS_WEBHOOK_URL: OPERATIONS },
  ]) {
    const { status, files } = install(bundle);
    assert.equal(status, 65, JSON.stringify(bundle));
    assert.deepEqual(Object.keys(files), [], 'a refused bundle leaves no file');
  }
});
