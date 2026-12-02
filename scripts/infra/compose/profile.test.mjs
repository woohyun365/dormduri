import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  buildComposeArgs,
  loadComposeInventory,
  parseComposeProfileCliArgs,
  resolveManagedNetworks,
} from './profile.mjs';

const repoRoot = resolve(import.meta.dirname, '../../..');

test('pnpm의 명시적 인자 separator를 profile 이름과 분리한다', () => {
  assert.deepEqual(parseComposeProfileCliArgs(['--', 'api-base', 'config']), {
    profileName: 'api-base',
    composeArgs: ['config'],
  });
  assert.deepEqual(parseComposeProfileCliArgs(['api-base', 'config']), {
    profileName: 'api-base',
    composeArgs: ['config'],
  });
});

test('production API profile에는 rehearsal과 stress overlay가 합성되지 않는다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const args = buildComposeArgs(inventory, 'api-base', ['config'], { repoRoot });
  const command = args.join(' ');

  // The base itself lives in infra/rehearsal/ (it is not a deploy input), so the overlays are ruled out by the exact file
  // list and by name.
  assert.deepEqual(
    args.filter((value, index) => args[index - 1] === '-f'),
    ['infra/rehearsal/compose.api.yml'],
  );
  assert.doesNotMatch(command, /compose\.api\.runtime\.yml|compose\.postgres\.yml/u);
  assert.doesNotMatch(command, /compose\.stress\.yml/u);
});

test('every profile composes only tracked files', () => {
  const tracked = new Set(
    execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' }).split('\0'),
  );
  const inventory = loadComposeInventory(repoRoot);
  const missing = Object.entries(inventory.profiles).flatMap(([name, profile]) =>
    profile.files.filter((file) => !tracked.has(file)).map((file) => `${name}: ${file}`),
  );
  assert.deepEqual(missing, []);
});

test('stress profile은 base, runtime resource, stress policy 순서로 합성된다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const args = buildComposeArgs(inventory, 'api-stress', ['config'], { repoRoot });
  const files = args.filter((value, index) => args[index - 1] === '-f');

  assert.deepEqual(files, [
    'infra/rehearsal/compose.api.yml',
    'infra/rehearsal/compose.api.runtime.yml',
    'apps/api/test/stress/docker/compose.stress.yml',
  ]);
  for (const profileName of [
    'api-rehearsal',
    'api-stress',
    'full-stack-api-rehearsal',
    'observability-rehearsal',
    'full-stack-web-rehearsal',
  ]) {
    assert.deepEqual(resolveManagedNetworks(inventory.profiles[profileName]), [
      'dormduri-observability',
    ]);
  }
  assert.deepEqual(
    resolveManagedNetworks(inventory.profiles['api-stress'], {
      OBSERVABILITY_NETWORK: 'custom-observability',
    }),
    ['custom-observability'],
  );
});

test('full-stack rehearsal profile은 production base와 resource budget, disposable DB만 합성한다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const args = buildComposeArgs(inventory, 'full-stack-api-rehearsal', ['config'], {
    repoRoot,
  });
  const files = args.filter((value, index) => args[index - 1] === '-f');

  assert.deepEqual(files, [
    'infra/rehearsal/compose.api.yml',
    'infra/rehearsal/compose.api.runtime.yml',
    'infra/rehearsal/compose.postgres.yml',
  ]);
  assert.equal(
    files.some((path) => path.includes('compose.stress.yml')),
    false,
  );
});

test('full-stack Web profile은 Web을 제품 resource budget과 함께 합성한다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const fullStackArgs = buildComposeArgs(inventory, 'full-stack-web-rehearsal', ['config'], {
    repoRoot,
  });
  const fullStackFiles = fullStackArgs.filter((value, index) => fullStackArgs[index - 1] === '-f');

  assert.ok(fullStackFiles.includes('infra/rehearsal/compose.web.yml'));
  assert.ok(fullStackFiles.includes('infra/observability/compose.resources.yml'));
});

test('production render source에는 stress 전용 key가 없고 resource budget은 rehearsal owner가 가진다', () => {
  const base = readFileSync(resolve(repoRoot, 'infra/rehearsal/compose.api.yml'), 'utf8');
  const runtime = readFileSync(
    resolve(repoRoot, 'infra/rehearsal/compose.api.runtime.yml'),
    'utf8',
  );
  const stress = readFileSync(
    resolve(repoRoot, 'apps/api/test/stress/docker/compose.stress.yml'),
    'utf8',
  );

  assert.doesNotMatch(base, /STRESS_|AUTH_THROTTLE_LIMIT/u);
  assert.match(runtime, /cpus:\s*'1\.50'/u);
  assert.match(runtime, /memory:\s*1408M/u);
  assert.doesNotMatch(runtime, /AUTH_THROTTLE_LIMIT/u);
  assert.match(stress, /AUTH_THROTTLE_LIMIT/u);
});

test('Web 단계 rehearsal은 운영 host compose를 그대로 쓰고 local 덮어쓰기만 더한다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const production = inventory.profiles['user-host'];
  const rehearsal = inventory.profiles['user-host-rehearsal'];
  assert.equal(production.classification, 'production-candidate');
  assert.deepEqual(production.files, ['infra/deploy/user/compose.yml']);
  // The deploy document runs the host compose under this project name.
  assert.equal(production.project, 'dormduri-web');
  assert.equal(rehearsal.classification, 'rehearsal-only');
  assert.deepEqual(rehearsal.files, [
    'infra/deploy/user/compose.yml',
    'infra/rehearsal/compose.user-host.yml',
  ]);
  assert.notEqual(rehearsal.project, production.project);
  // compose.web.yml stays the Web service of the full-stack rehearsal.
  for (const profile of [production, rehearsal]) {
    assert.ok(!profile.files.includes('infra/rehearsal/compose.web.yml'));
  }
  assert.deepEqual(resolveManagedNetworks(rehearsal), []);
});

test('runner overlay는 profile file 뒤에 붙고 profile 이름과 project는 그대로다', () => {
  const inventory = loadComposeInventory(repoRoot);
  const args = buildComposeArgs(inventory, 'api-base', ['build', 'api'], {
    repoRoot,
    projectName: 'runner-project',
    extraFiles: ['apps/api/test/stress/docker/compose.local-labels.yml'],
  });

  assert.deepEqual(args.slice(0, 3), ['compose', '-p', 'runner-project']);
  assert.deepEqual(
    args.filter((value, index) => args[index - 1] === '-f'),
    ['infra/rehearsal/compose.api.yml', 'apps/api/test/stress/docker/compose.local-labels.yml'],
  );
  assert.deepEqual(args.slice(-2), ['build', 'api']);
});

test('로컬 자원 label은 rehearsal·runner overlay에만 있고 운영 후보 compose에는 없다', () => {
  const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
  const labelKeys = /dormduri\.local\.created-by:[\s\S]*dormduri\.local\.run-id:/u;

  for (const path of [
    'infra/rehearsal/compose.api.yml',
    'infra/observability/compose.base.yml',
    'infra/observability/compose.production.yml',
    'infra/deploy/user/compose.yml',
  ]) {
    assert.doesNotMatch(read(path), /dormduri\.local\./u, path);
  }
  for (const path of [
    'infra/rehearsal/compose.api.runtime.yml',
    'infra/rehearsal/compose.postgres.yml',
    'infra/rehearsal/compose.web.yml',
    'infra/rehearsal/compose.user-host.yml',
    'apps/api/test/stress/docker/compose.local-labels.yml',
    'scripts/infra/rehearsal/full-stack/compose.volume-labels.api.yml',
    'scripts/infra/rehearsal/full-stack/compose.volume-labels.web.yml',
  ]) {
    assert.match(read(path), labelKeys, path);
  }
});

test('이름 있는 volume label은 실행마다 새 project를 만드는 full-stack overlay에만 있다', () => {
  // Compose keeps volume labels in the volume config hash; a fixed-name project whose labels change between runs
  // is asked to recreate (and lose) its volumes. See local-environments.md "로컬 Docker 자원 label과 확인".
  const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
  const volumeSection = (path) => read(path).split(/^volumes:$/mu)[1] ?? '';

  for (const path of [
    'infra/rehearsal/compose.api.runtime.yml',
    'infra/rehearsal/compose.observability.yml',
    'apps/api/test/stress/docker/compose.local-labels.yml',
  ]) {
    assert.doesNotMatch(volumeSection(path), /dormduri\.local\./u, path);
  }
  const fullStackRunner = read('scripts/infra/rehearsal/full-stack/index.mjs');
  for (const path of [
    'scripts/infra/rehearsal/full-stack/compose.volume-labels.api.yml',
    'scripts/infra/rehearsal/full-stack/compose.volume-labels.web.yml',
  ]) {
    assert.match(volumeSection(path), /dormduri\.local\.run-id:/u, path);
    assert.ok(fullStackRunner.includes(`'${path}'`), `full-stack runner appends ${path}`);
  }
  // The smoke API image keeps a fixed tag, so a per-run label value would leave an untagged image after every rebuild.
  assert.match(
    read('apps/api/test/stress/docker/run-dockerized-smoke.mjs'),
    /^process\.env\.LOCAL_RESOURCE_RUN_ID = 'local';$/mu,
  );
  const inventory = loadComposeInventory(repoRoot);
  const fullStackOnly = Object.entries(inventory.profiles)
    .filter(([, profile]) => profile.files.includes('infra/rehearsal/compose.postgres.yml'))
    .map(([name]) => name);
  assert.deepEqual(fullStackOnly, ['full-stack-api-rehearsal']);
  // compose.web.yml carries local Web assumptions (local image, loopback publish), so only the full-stack Web profile uses it.
  const webRehearsalOnly = Object.entries(inventory.profiles)
    .filter(([, profile]) => profile.files.includes('infra/rehearsal/compose.web.yml'))
    .map(([name]) => name);
  assert.deepEqual(webRehearsalOnly, ['full-stack-web-rehearsal']);
});
