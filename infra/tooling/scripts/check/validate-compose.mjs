#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveArtifactPath } from '../../../../scripts/artifacts/paths.mjs';
import { loadImageInventory, resolveImageReference } from '../artifacts/image-inventory.mjs';
import {
  BACKOFFICE_RENDER_ENVIRONMENT,
  checkBackofficeCompose,
  readSecretContract,
} from '../../../backoffice-host/scripts/compose-contract.mjs';
import {
  LOAD_TEST_RENDER_ENVIRONMENT,
  loadTestDifferenceProblems,
} from '../../../load-test/scripts/compose-contract.mjs';
import { buildComposeArgs, loadComposeInventory } from '../compose/profile.mjs';
import {
  apiEnvironmentFromExamples,
  checkUserHostBundleCompose,
  OBSERVABILITY_SERVICES,
  checkUserHostCompose,
  fragmentTextProblems,
  rehearsalDifferenceProblems,
  transitSubnetProblems,
  USER_HOST_RENDER_ENVIRONMENT,
} from '../../../user-host/scripts/compose-contract.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
const inventory = loadComposeInventory(repoRoot);
const failures = [];
// The Web stage host compose takes registry digest references that the deploy document sets; validation uses
// well-formed placeholders and a local test directory for the rehearsal overlay.
const userHostEnvironment = {
  ...USER_HOST_RENDER_ENVIRONMENT,
  ...LOAD_TEST_RENDER_ENVIRONMENT,
  USER_HOST_REHEARSAL_ROOT: resolveArtifactPath(repoRoot, [
    'infra',
    'user-host-rehearsal-validation',
  ]),
};
for (const profileName of Object.keys(inventory.profiles)) {
  const profile = inventory.profiles[profileName];
  const result = spawnSync(
    'docker',
    buildComposeArgs(inventory, profileName, ['config', '--quiet'], {
      repoRoot,
      envFile: profile.validationEnvFile,
    }),
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        ...(profileName.startsWith('user-host') ? userHostEnvironment : {}),
        API_IMAGE_TAG: process.env.API_IMAGE_TAG ?? 'validation-commit',
        API_RUNTIME_ENV_FILE: '../rehearsal/fixtures/empty.runtime-env',
        REHEARSAL_API_NETWORK: 'dormduri-validation-api',
        REHEARSAL_POSTGRES_PORT: '55432',
        REHEARSAL_DB_MIGRATION_PASSWORD: 'validation-migration-password',
        REHEARSAL_DB_RUNTIME_PASSWORD: 'validation-runtime-password',
        REHEARSAL_DB_RETENTION_PASSWORD: 'validation-retention-password',
        REHEARSAL_DB_DISCLOSURE_PASSWORD: 'validation-disclosure-password',
      },
    },
  );
  if (result.status !== 0) {
    failures.push(`${profileName}: ${(result.stderr || result.stdout).trim()}`);
  }
}

const productionBase = readFileSync(resolve(repoRoot, 'infra/rehearsal/compose.api.yml'), 'utf8');
if (/\bSTRESS_[A-Z0-9_]+\b|AUTH_THROTTLE_LIMIT/u.test(productionBase)) {
  failures.push('api-base: production candidate contains stress policy');
}

for (const [profileName, expectation] of Object.entries({
  'api-base': { stress: false, resources: false },
  'api-rehearsal': { stress: false, resources: true },
  'api-stress': { stress: true, resources: true },
  'api-stress-standalone': { stress: true, resources: false },
})) {
  const profile = inventory.profiles[profileName];
  const rendered = spawnSync(
    'docker',
    buildComposeArgs(inventory, profileName, ['config', '--format', 'json'], {
      repoRoot,
      envFile: profile.validationEnvFile,
    }),
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {
        ...process.env,
        API_IMAGE_TAG: process.env.API_IMAGE_TAG ?? 'validation-commit',
        API_RUNTIME_ENV_FILE: '../rehearsal/fixtures/empty.runtime-env',
        REHEARSAL_API_NETWORK: 'dormduri-validation-api',
        REHEARSAL_POSTGRES_PORT: '55432',
        REHEARSAL_DB_MIGRATION_PASSWORD: 'validation-migration-password',
        REHEARSAL_DB_RUNTIME_PASSWORD: 'validation-runtime-password',
        REHEARSAL_DB_RETENTION_PASSWORD: 'validation-retention-password',
        REHEARSAL_DB_DISCLOSURE_PASSWORD: 'validation-disclosure-password',
      },
    },
  );
  if (rendered.status !== 0) continue;
  const config = JSON.parse(rendered.stdout);
  const api = config.services?.api ?? {};
  const hasStressPolicy = Object.prototype.hasOwnProperty.call(
    api.environment ?? {},
    'AUTH_THROTTLE_LIMIT',
  );
  const hasResourceBudget = api.deploy?.resources?.limits?.memory === '1476395008';
  if (hasStressPolicy !== expectation.stress) {
    failures.push(`${profileName}: unexpected stress policy projection`);
  }
  if (hasResourceBudget !== expectation.resources) {
    failures.push(`${profileName}: unexpected resource budget projection`);
  }
}

// The bundle render enables the migrate and synthetic-account profiles so the one-off services are checked too.
function renderUserHost(profileName, profiles = []) {
  const result = spawnSync(
    'docker',
    buildComposeArgs(
      inventory,
      profileName,
      [...profiles.flatMap((name) => ['--profile', name]), 'config', '--format', 'json'],
      { repoRoot },
    ),
    { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...userHostEnvironment } },
  );
  if (result.status === 0) return JSON.parse(result.stdout);
  failures.push(`${profileName} render: ${result.stderr}`);
  return null;
}
const userHost = renderUserHost('user-host');
// 묶음 profile은 관측 설정 image의 판 조각(infra/observability/compose.images.yml)까지 넘기고 관측 단계처럼 observability profile을
// 켠다(API document 관측 단계의 compose 인자와 같다). 합성 계정 one-off(synthetic-account profile)도 같이 켜 묶음 검사가 본다.
const userHostBundle = renderUserHost('user-host-bundle', [
  'migrate',
  'observability',
  'synthetic-account',
]);
const userHostRehearsal = renderUserHost('user-host-rehearsal');
// 일회용 부하 시험 환경은 운영 조각을 그대로 읽는다. 같은 profile을 켠 운영 render와 다른 곳은 계약의 목록뿐이어야 한다.
const loadTest = renderUserHost('user-host-load-test', [
  'migrate',
  'observability',
  'synthetic-account',
]);
if (userHostBundle && loadTest) {
  for (const problem of loadTestDifferenceProblems(userHostBundle, loadTest)) {
    failures.push(`user-host-load-test: ${problem}`);
  }
}
if (userHost) {
  for (const problem of checkUserHostCompose(userHost)) failures.push(`user-host: ${problem}`);
}
if (userHostBundle) {
  // 관측 image는 local 관측 compose(infra/observability/compose.base.yml)와 같은 pin이다(image inventory owner).
  const images = loadImageInventory(repoRoot).images;
  const pins = Object.fromEntries(
    ['prometheus', 'loki', 'alloy', 'alertmanager', 'grafana'].map((name) => [
      name,
      resolveImageReference(
        repoRoot,
        images.find((image) => image.name === name),
      ),
    ]),
  );
  for (const problem of checkUserHostBundleCompose(
    userHostBundle,
    apiEnvironmentFromExamples(repoRoot),
    pins,
  )) {
    failures.push(`user-host-bundle: ${problem}`);
  }
}
// 관측 단계 밖 compose 호출(API migrate·rollout, Web document 두 조각의 `up --remove-orphans`)은 판 조각 없이 성립하고 관측
// service를 profile 밖에 둔다(저장소 구조 Phase S5b). 관측 service가 profile을 잃으면 image가 없어 이 render가 실패한다.
for (const profiles of [[], ['migrate']]) {
  const label = `user-host fragments without the image pins${profiles.length ? ` (--profile ${profiles})` : ''}`;
  const result = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      'dormduri-web',
      '-f',
      'infra/user-host/compose.yml',
      '-f',
      'infra/user-host/api/compose.yml',
      ...profiles.flatMap((name) => ['--profile', name]),
      'config',
      '--format',
      'json',
    ],
    { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...userHostEnvironment } },
  );
  if (result.status !== 0) {
    failures.push(`${label}: ${(result.stderr || result.stdout).trim()}`);
    continue;
  }
  const names = Object.keys(JSON.parse(result.stdout).services ?? {}).sort();
  const expected = ['api', 'ingress', ...profiles, 'web'].sort();
  if (JSON.stringify(names) !== JSON.stringify(expected))
    failures.push(`${label}: services ${names.join(', ')} are not ${expected.join(', ')}`);
  for (const name of Object.keys(OBSERVABILITY_SERVICES))
    if (names.includes(name)) failures.push(`${label}: ${name} runs without the image pins`);
}
// 합성 계정 document(infra/user-host/api/ssm/synthetic-account.sh)는 판 조각 없이 API 조각 하나와 synthetic-account profile만
// 넘긴다. 그 모양이 web 조각 없이 render되고 관측 service 없이 api와 그 one-off만 남는지 본다.
{
  const label = 'user-host API fragment alone (--profile synthetic-account)';
  const result = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      'dormduri-web',
      '-f',
      'infra/user-host/api/compose.yml',
      '--profile',
      'synthetic-account',
      'config',
      '--format',
      'json',
    ],
    { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...userHostEnvironment } },
  );
  if (result.status !== 0) failures.push(`${label}: ${(result.stderr || result.stdout).trim()}`);
  else {
    const names = Object.keys(JSON.parse(result.stdout).services ?? {}).sort();
    if (JSON.stringify(names) !== JSON.stringify(['api', 'synthetic-account']))
      failures.push(`${label}: services ${names.join(', ')} are not api, synthetic-account`);
  }
}
for (const problem of transitSubnetProblems(
  readFileSync(resolve(repoRoot, 'infra/user-host/ssm/lib.sh'), 'utf8'),
)) {
  failures.push(`user-host transit: ${problem}`);
}
for (const problem of fragmentTextProblems({
  web: readFileSync(resolve(repoRoot, 'infra/user-host/compose.yml'), 'utf8'),
  api: readFileSync(resolve(repoRoot, 'infra/user-host/api/compose.yml'), 'utf8'),
})) {
  failures.push(`user-host fragments: ${problem}`);
}
if (userHost && userHostRehearsal) {
  for (const problem of rehearsalDifferenceProblems(userHost, userHostRehearsal)) {
    failures.push(`user-host-rehearsal: ${problem}`);
  }
}

// 백오피스 host 묶음(backoffice-foundation D-BF2·D-BF16): one-off profile 둘까지 render해 그 service도 본다. Alloy image는
// 백오피스 관측 설정 image의 판 조각이 주고 Alloy는 observability profile에만 있다(document 관측 단계의 compose 인자와 같다).
const backofficeRender = spawnSync(
  'docker',
  [
    'compose',
    '-f',
    'infra/backoffice-host/compose.yml',
    '-f',
    'infra/backoffice-host/alloy/compose.images.yml',
    '--profile',
    'bootstrap',
    '--profile',
    'owner-recovery',
    '--profile',
    'observability',
    'config',
    '--format',
    'json',
  ],
  { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...BACKOFFICE_RENDER_ENVIRONMENT } },
);
// 앱 rollout·one-off는 판 조각 없이 성립하고 Alloy를 profile 밖에 둔다.
const backofficePinless = spawnSync(
  'docker',
  [
    'compose',
    '-f',
    'infra/backoffice-host/compose.yml',
    '--profile',
    'bootstrap',
    '--profile',
    'owner-recovery',
    'config',
    '--format',
    'json',
  ],
  { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, ...BACKOFFICE_RENDER_ENVIRONMENT } },
);
if (backofficePinless.status !== 0) {
  failures.push(`backoffice-host without the image pins: ${backofficePinless.stderr.trim()}`);
} else if (Object.hasOwn(JSON.parse(backofficePinless.stdout).services ?? {}, 'alloy')) {
  failures.push('backoffice-host without the image pins: alloy runs without the image pins');
}
if (backofficeRender.status !== 0) {
  failures.push(`backoffice-host render: ${backofficeRender.stderr}`);
} else {
  // 백오피스 Alloy 판 조각은 local 관측 compose와 같은 pin이다(image inventory `backoffice-alloy`·`alloy`).
  const alloyPin = resolveImageReference(
    repoRoot,
    loadImageInventory(repoRoot).images.find((image) => image.name === 'alloy'),
  );
  for (const problem of checkBackofficeCompose(JSON.parse(backofficeRender.stdout), {
    contract: readSecretContract(repoRoot),
    pins: { alloy: alloyPin },
    environment: BACKOFFICE_RENDER_ENVIRONMENT,
  })) {
    failures.push(`backoffice-host: ${problem}`);
  }
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(`Validated ${Object.keys(inventory.profiles).length} Compose profiles.`);
