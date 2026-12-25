import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, test, vi } from 'vitest';

import { commandSeconds } from './run-context.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

// 참조 host의 Docker 대신 apis 파일의 줄(id 이름 상태 만든-때)을 답하고, 바꾸는 명령은 calls에 적는다. ingress는 보낼 곳 파일을 그대로 읽는다.
const FAKE_DOCKER = `#!/usr/bin/env bash
cd "$LOAD_TEST_REFERENCE_BASE" || exit 1
item='{"Id":"%s","Name":"/%s","State":{"Status":"%s"},"Config":{"Labels":{}},"Mounts":[]}'
case "$*" in
  ps*service=ingress*) echo ingress-id ;;
  'ps -aq'*) cut -d ' ' -f 1 apis ;;
  'inspect -f'*) awk -v id="$4" '$1 == id { print $4 }' apis ;;
  inspect*)
    comma=''
    printf '['
    while read -r id name status _; do
      printf "$comma$item" "$id" "$name" "$status"
      comma=,
    done <apis
    printf ']' ;;
  exec*proxy-api.conf*) echo 'include api-upstream.conf;' ;;
  exec*__ingress/api-upstream*)
    if [ -f stuck ]; then name=$(cat stuck)
    else name=$(sed -n 's/^set $api_name \\(.*\\);$/\\1/p' mode/api-upstream.conf 2>/dev/null); fi
    echo "api-upstream=\${name:-api}" ;;
  'rm -f'*)
    grep -v "^$3 " apis >left
    mv left apis
    echo "rm $3" >>calls ;;
  'run -d'*) echo "$*" >>calls ;;
  logs*) echo 'READY 1' ;;
  compose*)
    text="$*"
    echo "compose up \${text#* up }" >>calls ;;
esac
`;

// 만든 때의 끝자리 0이 빠진다. 글자로 견주면 새 API(.12)가 옛 API(.1)보다 앞에 온다. 새 API의 줄이 먼저 나오게 둔다.
const OLD = {
  ...{ id: 'a1', name: 'dormduri-web-api-2', status: 'running' },
  created: '2026-12-25T03:00:05.1Z',
};
const NEW = {
  ...{ id: 'b2', name: 'dormduri-web-api-1', status: 'running' },
  created: '2026-12-25T03:00:05.12Z',
};
// 명령 하나가 짧은 process를 수십 개 띄운다. 바쁜 machine에서는 5초를 넘길 수 있다.
vi.setConfig({ testTimeout: 60_000 });
let bin;
let base;

beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), 'reference-host-bin-'));
  writeFileSync(join(bin, 'docker'), FAKE_DOCKER, { mode: 0o755 });
  writeFileSync(join(bin, 'sleep'), '#!/bin/sh\n', { mode: 0o755 });
});
afterAll(() => rmSync(bin, { recursive: true }));
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'reference-host-'));
  for (const path of ['mode', 'load-test/bundle']) mkdirSync(join(base, path), { recursive: true });
  copyFileSync(
    here('../../user-host/api/ssm/rollout.sh'),
    join(base, 'load-test/bundle/rollout.sh'),
  );
});
afterEach(() => rmSync(base, { recursive: true }));

const lines = (path) =>
  existsSync(join(base, path))
    ? readFileSync(join(base, path), 'utf8').split('\n').filter(Boolean)
    : [];

function host({ apis, stuck }, ...args) {
  rmSync(join(base, 'calls'), { force: true });
  if (stuck) writeFileSync(join(base, 'stuck'), stuck);
  writeFileSync(
    join(base, 'apis'),
    apis.map(({ id, name, status, created }) => `${id} ${name} ${status} ${created}\n`).join(''),
  );
  const { status, stderr } = spawnSync('bash', [here('./reference-host.sh'), ...args], {
    encoding: 'utf8',
    input: '',
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      LOAD_TEST_REFERENCE_BASE: base,
    },
  });
  return {
    ...{ status, stderr },
    ids: lines('apis').map((line) => line.split(' ')[0]),
    calls: lines('calls'),
    route: lines('mode/api-upstream.conf')[0] ?? null,
  };
}

test('requests go to the API that was made later', () => {
  const { status, route } = host({ apis: [NEW, OLD] }, 'api-switch');
  assert.equal(status, 0);
  assert.equal(route, `set $api_name ${NEW.name};`);
});

test('the API that was made first is the one that stops', () => {
  const { status, ids } = host({ apis: [NEW, OLD] }, 'api-stop-old');
  assert.equal(status, 0);
  assert.deepEqual(ids, [NEW.id]);
});

test.each(['api-check', 'api-hand-over', 'api-switch', 'api-stop-old'])(
  '%s does nothing unless two APIs run',
  (command) => {
    for (const apis of [[OLD], [OLD, { ...NEW, status: 'exited' }]]) {
      const { status, ids, route, calls, stderr } = host({ apis }, command);
      assert.equal(status, 1);
      assert.match(stderr, /FAILED step=api-pair/u);
      assert.deepEqual([ids.length, route, calls], [apis.length, null, []]);
    }
  },
);

test('a new API starts beside the one that keeps the requests', () => {
  // 가짜 Docker는 container를 만들지 않으므로 띄운 뒤 둘인지 보는 확인에서 멈춘다.
  const { route, calls, stderr } = host({ apis: [OLD] }, 'api-beside');
  assert.equal(route, `set $api_name ${OLD.name};`);
  assert.deepEqual(calls, [
    'compose up -d --no-deps --no-recreate --scale api=2 --wait --wait-timeout 180 api',
  ]);
  assert.match(stderr, /FAILED step=api-pair/u);
});

test('an ingress that does not take the new name stops the switch', () => {
  const { status, stderr, route } = host({ apis: [NEW, OLD], stuck: OLD.name }, 'api-switch');
  assert.equal(status, 1);
  assert.match(stderr, /FAILED step=api-route/u);
  assert.notEqual(route, `set $api_name ${NEW.name};`);
});

test('going back to one API removes the later one after the default route is confirmed', () => {
  writeFileSync(join(base, 'mode/api-upstream.conf'), `set $api_name ${NEW.name};\n`);
  const { status, ids, route, calls } = host({ apis: [NEW, OLD] }, 'api-single');
  assert.equal(status, 0);
  assert.equal(route, null);
  assert.deepEqual(ids, [OLD.id]);
  assert.deepEqual(calls, [
    `rm ${NEW.id}`,
    'compose up -d --no-deps --force-recreate --scale api=1 --wait --wait-timeout 180 api',
  ]);
});

test('the command that writes notifications runs as the user of the API image', () => {
  writeFileSync(join(base, 'load-test/compose.env'), 'LOAD_TEST_RUN_ID=7\n');
  const { status, calls } = host({ apis: [OLD] }, 'start-notifications', '1', '120', '60', '1');
  assert.equal(status, 0);
  const run = calls.find((call) => call.startsWith('run -d'));
  assert.match(run, /MIGRATION_DATABASE_URL:\/run\/database-url:ro/u);
  assert.match(run, / 7 1 120 60 1$/u);
  assert.doesNotMatch(run, /--user|-u /u);
});

test('going back to one API keeps the only one that is left', () => {
  const { status, ids, calls } = host({ apis: [NEW] }, 'api-single');
  assert.equal(status, 0);
  assert.deepEqual(ids, [NEW.id]);
  assert.equal(calls.length, 1);
});

test('nothing is removed while the default route is not confirmed', () => {
  const { status, ids, calls } = host({ apis: [NEW, OLD], stuck: NEW.name }, 'api-single');
  assert.equal(status, 1);
  assert.deepEqual([ids, calls], [[NEW.id, OLD.id], []]);
});

test('the commands that wait longer have their own time limit', () => {
  assert.deepEqual(
    ['api-beside', 'api-check', 'api-hand-over', 'api-switch', 'api-stop-old', 'api-single'].map(
      commandSeconds,
    ),
    [240, 180, 240, 180, 180, 240],
  );
  assert.equal(commandSeconds('containers'), 180);
});
