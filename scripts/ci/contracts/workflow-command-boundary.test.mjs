import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();

function read(path) {
  return readFileSync(resolve(repoRoot, path), 'utf8');
}

function readPackage(path) {
  return JSON.parse(read(path)).scripts;
}

// pnpm runs package scripts with sh, which expands an unquoted `**` like `*`, one directory level deep (#660). A recursive
// glob reaches its tool only when it is quoted.
function unquotedGlobstars(command) {
  const offsets = [];
  let quote = null;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index];
    if (quote) {
      if (character === quote) quote = null;
      else if (character === '\\' && quote === '"') index += 1;
    } else if (character === '\\') {
      index += 1;
    } else if (character === "'" || character === '"') {
      quote = character;
    } else if (character === '*' && command[index + 1] === '*') {
      offsets.push(index);
      index += 1;
    }
  }
  return offsets;
}

function workspacePackagePaths() {
  return [
    'package.json',
    ...['apps', 'packages'].flatMap((directory) =>
      readdirSync(resolve(repoRoot, directory), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${directory}/${entry.name}/package.json`)
        .filter((path) => existsSync(resolve(repoRoot, path))),
    ),
  ];
}

function scriptValue(scripts, key) {
  assert.equal(typeof scripts[key], 'string', `missing script: ${key}`);
  return scripts[key];
}

function assertIncludesAll(source, capabilities) {
  for (const capability of capabilities) {
    assert.ok(source.includes(capability), `missing ${capability}`);
  }
}

function occurrences(source, value) {
  return source.split(value).length - 1;
}

function workflowJob(source, jobId) {
  const marker = `  ${jobId}:\n`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing workflow job: ${jobId}`);

  const jobAndFollowing = source.slice(start);
  const nextJobOffset = jobAndFollowing.slice(marker.length).search(/\n  [a-z][a-z0-9_-]*:\n/u);
  return nextJobOffset === -1
    ? jobAndFollowing
    : jobAndFollowing.slice(0, marker.length + nextJobOffset);
}

// Renovate moves the pnpm/action-setup SHA and version comment, so the contract is one full-SHA pin shared by every
// workflow instead of a copied SHA value.
const PNPM_SETUP_PIN = /uses: pnpm\/action-setup@([^\s#]+)(?: # (\S+))?$/gmu;

function pnpmSetupPins(sources) {
  return sources.flatMap((source) =>
    [...source.matchAll(PNPM_SETUP_PIN)].map(([, reference, versionComment]) => ({
      reference,
      versionComment,
    })),
  );
}

function assertSinglePnpmSetupPin(pins) {
  assert.ok(pins.length > 0, 'missing pnpm/action-setup');
  for (const { reference, versionComment } of pins) {
    assert.match(
      reference,
      /^[a-f0-9]{40}$/u,
      `pnpm/action-setup@${reference} is not a full commit SHA`,
    );
    assert.match(
      versionComment ?? '',
      /^v\d+\.\d+\.\d+$/u,
      `pnpm/action-setup@${reference} lacks a version comment`,
    );
  }
  assert.equal(
    new Set(pins.map(({ reference, versionComment }) => `${reference} ${versionComment}`)).size,
    1,
    'every workflow must pin the same pnpm/action-setup commit',
  );
}

const rootScripts = readPackage('package.json');
const apiScripts = readPackage('apps/api/package.json');
const webScripts = readPackage('apps/web/package.json');
const sharedScripts = readPackage('packages/shared/package.json');

test('package scripts quote ** globs so sh does not shorten them to one directory level', () => {
  for (const command of ['eslint src/**/*.ts', 'prettier --write "src/**/*.ts" test/**/*.ts']) {
    assert.notDeepEqual(unquotedGlobstars(command), [], command);
  }
  for (const command of [
    'eslint "src/**/*.ts" "test/**/*.ts" vitest.config.ts',
    "pnpm -r --parallel --filter './apps/**' dev",
    'echo \\*\\* "a \\" **"',
  ]) {
    assert.deepEqual(unquotedGlobstars(command), [], command);
  }

  const violations = workspacePackagePaths().flatMap((path) =>
    Object.entries(readPackage(path) ?? {})
      .filter(([, command]) => unquotedGlobstars(command).length > 0)
      .map(([name, command]) => `${path} ${name}: ${command}`),
  );
  assert.deepEqual(violations, []);
});

test('public package commands prepare themselves while CI capabilities stay preparation-free', () => {
  for (const [publicCommand, preparedCommand] of [
    ['build', 'ci:build'],
    ['lint', 'ci:lint'],
    ['typecheck', 'ci:typecheck'],
    ['test', 'ci:test:unit'],
    ['test:integration', 'ci:test:integration'],
    ['test:e2e', 'ci:test:e2e'],
    ['test:stress', 'ci:test:stress'],
    ['test:ci', 'ci:test'],
  ]) {
    assertIncludesAll(scriptValue(apiScripts, publicCommand), ['ci:prepare', preparedCommand]);
    assert.doesNotMatch(scriptValue(apiScripts, preparedCommand), /ci:prepare/);
  }

  for (const [publicCommand, preparedCommand] of [
    ['build', 'ci:build'],
    ['lint', 'ci:lint'],
    ['typecheck', 'ci:typecheck'],
    ['test', 'ci:test'],
    ['test:coverage', 'ci:test:coverage'],
    ['storybook:build', 'ci:storybook:build'],
  ]) {
    assertIncludesAll(scriptValue(webScripts, publicCommand), ['ci:prepare', preparedCommand]);
    assert.doesNotMatch(scriptValue(webScripts, preparedCommand), /ci:prepare/);
  }

  assertIncludesAll(scriptValue(webScripts, 'e2e'), ['ci:prepare', 'ci:build', 'ci:e2e']);
  assert.doesNotMatch(scriptValue(webScripts, 'ci:e2e'), /ci:build/);
  assertIncludesAll(scriptValue(sharedScripts, 'test'), ['build', 'test:prepared']);
  assert.doesNotMatch(scriptValue(sharedScripts, 'test:prepared'), /build/);
});

test('Web product typecheck refreshes generated Next route types exactly once before tsc', () => {
  assert.equal(scriptValue(webScripts, 'ci:typegen'), 'next typegen');

  const typecheck = scriptValue(webScripts, 'ci:typecheck');
  assert.equal(occurrences(typecheck, 'ci:typegen'), 1);
  assert.ok(typecheck.indexOf('ci:typegen') < typecheck.indexOf('ci:typecheck:product'));
});

test('root commands expose prepared aggregate capabilities', () => {
  for (const capability of [
    'api:prepare',
    'api:check',
    'api:check:prepared',
    'api:test:ci',
    'api:test:ci:prepared',
    'api:build',
    'api:build:prepared',
    'backoffice-api:prepare',
    'backoffice-api:check',
    'backoffice-api:check:prepared',
    'backoffice-api:test:prepared',
    'backoffice-api:test:integration:prepared',
    'backoffice-api:build:prepared',
    'backoffice-web:prepare',
    'backoffice-web:check',
    'backoffice-web:check:prepared',
    'backoffice-web:test:prepared',
    'backoffice-web:build:prepared',
    'backoffice-web:e2e:prepared',
    'backoffice-web:storybook:build:prepared',
    'backoffice-web:storybook:check:prepared',
    'web:prepare',
    'web:check',
    'web:check:prepared',
    'web:e2e',
    'web:e2e:prepared',
    'shared:test',
    'shared:test:prepared',
  ]) {
    assert.equal(
      typeof rootScripts[capability],
      'string',
      `missing root capability: ${capability}`,
    );
  }
});

test('infrastructure env commands prepare their Shared type dependency', () => {
  assert.equal(scriptValue(rootScripts, 'infra:env:prepare'), 'pnpm shared:build');
  assertIncludesAll(scriptValue(rootScripts, 'infra:env:generate'), [
    'pnpm infra:env:prepare',
    'pnpm --dir apps/api env:manifest:generate',
  ]);
  assertIncludesAll(scriptValue(rootScripts, 'infra:env:check'), [
    'pnpm infra:env:prepare',
    'pnpm --dir apps/api env:manifest:check',
    'validate-env-projections.mjs',
  ]);
});

for (const workflow of [
  {
    path: '.github/workflows/api-ci.yml',
    prepare: 'pnpm api:prepare',
    prepareCount: 2,
    required: [
      'pnpm api:check:prepared',
      'pnpm api:test:runtime-config-health-contract:prepared',
      'pnpm api:test:prepared',
      'pnpm --dir apps/api ci:test:integration:shard',
      'pnpm api:test:e2e:prepared',
      'pnpm api:test:stress:prepared',
      'pnpm api:build:prepared',
    ],
    forbidden: ['pnpm shared:build', 'pnpm api:prisma:generate'],
  },
  {
    path: '.github/workflows/backoffice-ci.yml',
    // Two runners (API gate, Web gate); the Web e2e drives the API build, so both prepare the API.
    prepare: 'pnpm backoffice-api:prepare',
    prepareCount: 2,
    required: [
      'pnpm backoffice-api:check:prepared',
      'pnpm backoffice-api:test:prepared',
      'pnpm backoffice-api:test:integration:prepared',
      'pnpm backoffice-api:build:prepared',
      'pnpm backoffice-web:lint:prepared',
      'pnpm backoffice-web:typecheck:prepared',
      'pnpm backoffice-web:test:prepared',
      'pnpm backoffice-web:build:prepared',
      'pnpm backoffice-web:storybook:build:prepared',
      'pnpm backoffice-web:storybook:check:prepared',
      'pnpm backoffice-web:e2e:prepared',
    ],
    forbidden: ['pnpm shared:build', 'pnpm api:prisma:generate', 'pnpm api:prepare'],
  },
  {
    path: '.github/workflows/web-ci.yml',
    prepare: 'pnpm web:prepare',
    prepareCount: 2,
    required: [
      'pnpm web:lint:prepared',
      'pnpm web:typecheck:prepared',
      'pnpm e2e:lint:prepared',
      'pnpm e2e:typecheck:prepared',
      'pnpm web:test:prepared',
      'pnpm web:build:prepared',
      'pnpm web:e2e:prepared',
    ],
    forbidden: ['pnpm shared:build'],
  },
]) {
  test(`${workflow.path} prepares each runner and invokes prepared capabilities`, () => {
    const source = read(workflow.path);
    assert.equal(occurrences(source, workflow.prepare), workflow.prepareCount);
    assertIncludesAll(source, workflow.required);
    for (const command of workflow.forbidden) {
      assert.ok(!source.includes(command), `unexpected ${command}`);
    }
  });
}

test('the monorepo orchestrator always produces a fail-closed summary', () => {
  const orchestrator = read('.github/workflows/ci.yml');
  const apiWorkflow = read('.github/workflows/api-ci.yml');
  const backofficeWorkflow = read('.github/workflows/backoffice-ci.yml');
  const webWorkflow = read('.github/workflows/web-ci.yml');
  const infraWorkflow = read('.github/workflows/infra-ci.yml');

  assertIncludesAll(orchestrator, [
    'pull_request:',
    'push:',
    'node scripts/ci/lanes/classify-changes.mjs',
    'node scripts/ci/lanes/run-repo-policy.mjs',
    'uses: ./.github/workflows/api-ci.yml',
    'uses: ./.github/workflows/backoffice-ci.yml',
    'uses: ./.github/workflows/web-ci.yml',
    'uses: ./.github/workflows/infra-ci.yml',
    'Shared contract gate',
    'CI summary',
    'if: ${{ always() }}',
  ]);
  assert.match(orchestrator, /push:\s*\n\s*branches:\s*\n\s*- main/u);
  assert.doesNotMatch(orchestrator, /push:\s*\n\s*branches:[\s\S]{0,80}\n\s*- dev/u);
  assertIncludesAll(orchestrator, [
    'uses: pnpm/action-setup@',
    'pnpm install --frozen-lockfile',
    'formatting_scope: ${{ steps.changes.outputs.formatting_scope }}',
    'formatting_paths: ${{ steps.changes.outputs.formatting_paths_json }}',
    'node scripts/ci/lanes/check-formatting.mjs',
  ]);
  assertIncludesAll(apiWorkflow, ['workflow_call:', 'cache: pnpm']);
  assertIncludesAll(backofficeWorkflow, ['workflow_call:', 'cache: pnpm']);
  assertIncludesAll(webWorkflow, ['workflow_call:', 'cache: pnpm']);
  assertIncludesAll(infraWorkflow, ['workflow_call:', 'permissions:', 'contents: read']);
  assert.ok(!apiWorkflow.includes('pull_request:'));
  assert.ok(!backofficeWorkflow.includes('pull_request:'));
  assert.ok(!webWorkflow.includes('pull_request:'));
  assert.ok(!infraWorkflow.includes('pull_request:'));
});

test('every workflow pins pnpm/action-setup to one full commit SHA with its version comment', () => {
  assertSinglePnpmSetupPin(pnpmSetupPins([workflowSources()]));

  const sha = (character) => character.repeat(40);
  const pinned = `        uses: pnpm/action-setup@${sha('a')} # v6.0.10`;
  assert.doesNotThrow(() => assertSinglePnpmSetupPin(pnpmSetupPins([pinned, pinned])));
  assert.doesNotThrow(() =>
    assertSinglePnpmSetupPin(
      pnpmSetupPins([`        uses: pnpm/action-setup@${sha('b')} # v6.1.0`]),
    ),
  );
  assert.throws(
    () => assertSinglePnpmSetupPin(pnpmSetupPins(['        uses: pnpm/action-setup@v6 # v6.0.10'])),
    /not a full commit SHA/u,
  );
  assert.throws(
    () => assertSinglePnpmSetupPin(pnpmSetupPins([`        uses: pnpm/action-setup@${sha('a')}`])),
    /lacks a version comment/u,
  );
  assert.throws(
    () =>
      assertSinglePnpmSetupPin(
        pnpmSetupPins([pinned, `        uses: pnpm/action-setup@${sha('b')} # v6.1.0`]),
      ),
    /same pnpm\/action-setup commit/u,
  );
  assert.throws(() => assertSinglePnpmSetupPin([]), /missing pnpm\/action-setup/u);
});

test('the repository policy gate gives pnpm setup bounded headroom before policy execution', () => {
  const repositoryPolicyJob = workflowJob(read('.github/workflows/ci.yml'), 'repo_policy');

  assert.match(repositoryPolicyJob, /^    timeout-minutes: 15$/mu);
  assert.match(
    repositoryPolicyJob,
    /- name: Setup pnpm\n\s+timeout-minutes: 10\n\s+uses: pnpm\/action-setup@[a-f0-9]{40} # v\d+\.\d+\.\d+$/mu,
  );
  assert.equal(occurrences(repositoryPolicyJob, 'timeout-minutes:'), 2);
  assertIncludesAll(repositoryPolicyJob, [
    'pnpm install --frozen-lockfile',
    'node scripts/ci/lanes/run-repo-policy.mjs --suite repo-policy',
    'FORMATTING_SCOPE: ${{ needs.classify.outputs.formatting_scope }}',
    'FORMATTING_PATHS: ${{ needs.classify.outputs.formatting_paths }}',
    'node scripts/ci/lanes/check-formatting.mjs',
  ]);
});

test('the agent workflow gate runs the agent suite without installing packages', () => {
  const ci = read('.github/workflows/ci.yml');
  const agentJob = workflowJob(ci, 'agent_workflow');

  assertIncludesAll(workflowJob(ci, 'classify'), [
    'agent_workflow: ${{ steps.changes.outputs.agentWorkflow }}',
  ]);
  assertIncludesAll(agentJob, [
    'name: Agent workflow gate',
    'needs: classify',
    "if: ${{ needs.classify.outputs.agent_workflow == 'true' }}",
    "node-version: '26'",
    'node scripts/ci/lanes/run-repo-policy.mjs --suite agent-workflow',
  ]);
  for (const installStep of ['pnpm install', 'pnpm/action-setup', 'cache: pnpm'])
    assert.ok(!agentJob.includes(installStep), `agent workflow gate must not use ${installStep}`);
});

const PULL_REQUEST_CONDITION = "${{ github.event_name == 'pull_request' }}";

function workflowSources() {
  return readdirSync(resolve(repoRoot, '.github/workflows'))
    .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
    .map((fileName) => read(`.github/workflows/${fileName}`))
    .join('\n');
}

test('the lifecycle gate reads every pull request without waiting for classification', () => {
  const lifecycleJob = workflowJob(read('.github/workflows/ci.yml'), 'lifecycle_gate');

  assertIncludesAll(lifecycleJob, [
    'name: Lifecycle gate',
    `if: ${PULL_REQUEST_CONDITION}`,
    'pull-requests: read',
    'fetch-depth: 0',
    "node-version: '26'",
    'node scripts/ci/lifecycle/run.mjs',
  ]);
  assert.doesNotMatch(
    lifecycleJob,
    /^ {4}needs:/mu,
    'the lifecycle gate must not wait for classify',
  );
  assert.ok(
    !lifecycleJob.includes('needs.classify'),
    'the lifecycle gate must not read classify outputs',
  );
  for (const installStep of ['pnpm install', 'pnpm/action-setup', 'cache: pnpm'])
    assert.ok(!lifecycleJob.includes(installStep), `lifecycle gate must not use ${installStep}`);
  assert.ok(
    !workflowSources().includes('github.event.pull_request.body'),
    'workflows must read the pull request body through the API, not an expression',
  );
});

// A summary need is selected by its classify output or, for a job that runs on every pull request, by that job's own
// event condition. Any other source would let a failed need pass as unselected.
function selectionSource(ci, summary, job) {
  const selected = summary.match(new RegExp(`^ +${job.toUpperCase()}_SELECTED: (.+)$`, 'mu'))?.[1];
  if (selected === `\${{ needs.classify.outputs.${job} }}`) return 'classify';
  const condition = workflowJob(ci, job).match(/^ {4}if: (.+)$/mu)?.[1];
  return selected === PULL_REQUEST_CONDITION && condition === PULL_REQUEST_CONDITION
    ? 'event'
    : null;
}

test('the CI summary fails closed for every lane job it waits for', () => {
  const ci = read('.github/workflows/ci.yml');
  const summary = workflowJob(ci, 'ci-summary');
  const needs = [...summary.matchAll(/^      - ([a-z_]+)$/gmu)].map((match) => match[1]);
  assert.ok(needs.includes('agent_workflow'), 'ci-summary must wait for agent_workflow');
  assert.ok(needs.includes('lifecycle_gate'), 'ci-summary must wait for lifecycle_gate');
  for (const job of needs.filter((name) => name !== 'classify')) {
    const env = job.toUpperCase();
    assert.ok(
      selectionSource(ci, summary, job),
      `${job} must be selected by a classify output or its own event condition`,
    );
    assertIncludesAll(summary, [
      `${env}_RESULT: \${{ needs.${job}.result }}`,
      `"$${env}_SELECTED" "$${env}_RESULT"`,
    ]);
  }
  assert.equal(selectionSource(ci, summary, 'lifecycle_gate'), 'event');
});

test('the summary selection check rejects a need without a classify output or its own event condition', () => {
  const ci = [
    'jobs:',
    '  constant:',
    '    runs-on: ubuntu-slim',
    '  push_only:',
    "    if: ${{ github.event_name == 'push' }}",
    '  classified:',
    "    if: ${{ needs.classify.outputs.web == 'true' }}",
    '  ci-summary:',
    '    needs:',
    '      - constant',
    '      - push_only',
    '      - classified',
    '    steps:',
    '      - env:',
    "          CONSTANT_SELECTED: 'true'",
    `          PUSH_ONLY_SELECTED: ${PULL_REQUEST_CONDITION}`,
    `          CLASSIFIED_SELECTED: ${PULL_REQUEST_CONDITION}`,
    '',
  ].join('\n');
  const summary = workflowJob(ci, 'ci-summary');

  for (const job of ['constant', 'push_only', 'classified'])
    assert.equal(selectionSource(ci, summary, job), null, job);
});

test('infrastructure CI separates static and container-backed validation', () => {
  const infraWorkflow = read('.github/workflows/infra-ci.yml');

  assertIncludesAll(infraWorkflow, [
    'Infrastructure static gate',
    'Infrastructure container config gate',
    'pnpm infra:check:static',
    'pnpm infra:check:runtime',
    'retention-days: 7',
    'timeout-minutes: 15',
  ]);
  assert.match(scriptValue(rootScripts, 'infra:check'), /scripts\/infra\/check\/run\.mjs$/u);
  assert.match(
    scriptValue(rootScripts, 'infra:check:static'),
    /scripts\/infra\/check\/run\.mjs --static$/u,
  );
  assert.match(
    scriptValue(rootScripts, 'infra:check:runtime'),
    /scripts\/infra\/check\/run\.mjs --runtime$/u,
  );
  assert.ok(!infraWorkflow.includes('secrets.'));
  assert.ok(infraWorkflow.includes('runner.temp'));
  assertIncludesAll(infraWorkflow, [
    'KNU_ARTIFACTS_DIR=$RUNNER_TEMP/dormduri-artifacts',
    '>> "$GITHUB_ENV"',
  ]);
  assert.ok(!infraWorkflow.includes('KNU_ARTIFACTS_DIR: ${{ runner.temp }}'));
  assert.ok(!infraWorkflow.includes('.omx/'));
});

test('API CI migrates its fresh public schema before generating TypedSQL artifacts', () => {
  const apiWorkflow = read('.github/workflows/api-ci.yml');

  assertIncludesAll(apiWorkflow, [
    '--stage=schema',
    'pnpm --dir packages/database exec prisma migrate deploy --schema prisma/schema.prisma',
    '--stage=schema-diff',
    'pnpm --dir packages/database exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code',
    'pnpm api:prepare',
    '--stage=runtime-config-health-contract',
    '--stage=unit',
    '--stage=integration-db',
    '--stage=e2e-db',
    '--stage=stress-harness',
  ]);
  assert.ok(
    apiWorkflow.indexOf('prisma migrate deploy') < apiWorkflow.indexOf('prisma migrate diff'),
  );
  assert.ok(apiWorkflow.indexOf('prisma migrate diff') < apiWorkflow.indexOf('pnpm api:prepare'));
});

test('Backoffice CI migrates the public schema before TypedSQL and times every stage', () => {
  const backofficeWorkflow = read('.github/workflows/backoffice-ci.yml');
  const webStart = backofficeWorkflow.indexOf('\n  backoffice-web:');
  assert.ok(webStart > 0, 'the backoffice Web job must be found');
  const jobs = {
    api: backofficeWorkflow.slice(0, webStart),
    web: backofficeWorkflow.slice(webStart),
  };
  const stages = {
    api: ['install', 'schema', 'prepare', 'static', 'unit', 'integration-db', 'build'],
    web: [
      'install',
      'schema',
      'prepare',
      'static',
      'typecheck',
      'unit',
      'build',
      'api-build',
      'browser-install',
      'storybook',
      'storybook-check',
      'e2e',
    ],
  };

  for (const [name, job] of Object.entries(jobs)) {
    assertIncludesAll(job, [
      'pnpm --dir packages/database exec prisma migrate deploy --schema prisma/schema.prisma',
      // The `--` after the stage name keeps one stage from matching another that starts with it (`storybook`).
      ...stages[name].map((stage) => `--stage=${stage} -- `),
      'total_duration_seconds',
      'pnpm_store_cache',
    ]);
    assert.ok(
      job.indexOf('prisma migrate deploy') < job.indexOf('pnpm backoffice-api:prepare'),
      `${name}: migrate before the TypedSQL prepare`,
    );
    assert.equal(occurrences(job, 'services:'), 1, `${name}: one PostgreSQL service`);
  }
});

test('API integration shards own isolated runners and PostgreSQL services', () => {
  const apiWorkflow = read('.github/workflows/api-ci.yml');

  assertIncludesAll(apiWorkflow, [
    'api-integration:',
    'fail-fast: false',
    "shard: '1/2'",
    "shard: '2/2'",
    'DORMDURI_API_INTEGRATION_SHARD: ${{ matrix.shard }}',
    'DORMDURI_API_INTEGRATION_DATABASE_ROLES: separated',
    'pnpm --dir apps/api ci:test:integration:shard',
  ]);
  assert.equal(occurrences(apiWorkflow, 'services:'), 2);
  assert.equal(occurrences(apiWorkflow, 'POSTGRES_DB: dormduri'), 2);
});

test('app workflows publish comparable stage timing and cache evidence', () => {
  const apiWorkflow = read('.github/workflows/api-ci.yml');
  const webWorkflow = read('.github/workflows/web-ci.yml');

  assertIncludesAll(apiWorkflow, [
    'run-timed-command.mjs',
    '--stage=install',
    '--stage=static',
    '--stage=build',
    'total_duration_seconds',
    'pnpm_store_cache',
  ]);
  assertIncludesAll(webWorkflow, [
    'id: next-cache',
    'run-timed-command.mjs',
    '--stage=unit',
    '--stage=build',
    '--stage=browser',
    'next_build_cache_hit',
    'total_duration_seconds',
  ]);
});

test('compiler cache stays small, architecture-aware, and owner-local', () => {
  const orchestrator = read('.github/workflows/ci.yml');
  const apiWorkflow = read('.github/workflows/api-ci.yml');
  const webWorkflow = read('.github/workflows/web-ci.yml');

  assert.ok(!apiWorkflow.includes('API TypeScript build info'));
  assert.ok(!apiWorkflow.includes('apps/api/dist/.tsbuildinfo'));
  assertIncludesAll(webWorkflow, [
    'path: apps/web/.next/cache',
    'Restore Web TypeScript build info',
    'Save Web TypeScript build info',
    'apps/web/*.tsbuildinfo',
    '${{ runner.os }}-${{ runner.arch }}-web-tsc-',
  ]);
});

// Renovate moves the standard Ubuntu label of every workflow in one update, so the contract is the runner structure: the
// stateless orchestration jobs use the one-core runner and every other job shares one standard Ubuntu label.
const ORCHESTRATION_JOBS = ['ci.yml classify', 'ci.yml lifecycle_gate', 'ci.yml ci-summary'];

function workflowRunners() {
  return readdirSync(resolve(repoRoot, '.github/workflows'))
    .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
    .flatMap((fileName) => {
      const source = read(`.github/workflows/${fileName}`);
      const jobs = source.slice(source.search(/^jobs:$/mu));
      const runners = [];
      let job = null;
      for (const line of jobs.split('\n')) {
        job = /^ {2}([A-Za-z0-9_-]+):\s*$/u.exec(line)?.[1] ?? job;
        const label = /^ {4}runs-on:\s*(\S+)\s*$/u.exec(line)?.[1];
        if (label) runners.push({ job: `${fileName} ${job}`, label });
      }
      assert.equal(
        runners.length,
        occurrences(source, 'runs-on:'),
        `${fileName} has a runs-on outside a job`,
      );
      return runners;
    });
}

test('orchestration jobs use the one-core runner and every other job shares one standard Ubuntu label', () => {
  const runners = workflowRunners();
  const orchestration = runners.filter(({ job }) => ORCHESTRATION_JOBS.includes(job));
  const standard = runners.filter(({ job }) => !ORCHESTRATION_JOBS.includes(job));

  assert.deepEqual(orchestration.map(({ job }) => job).sort(), [...ORCHESTRATION_JOBS].sort());
  for (const { job, label } of orchestration) assert.equal(label, 'ubuntu-slim', job);
  assert.ok(standard.length > 0);
  for (const { job, label } of standard) {
    assert.match(label, /^ubuntu-[0-9]{2}\.[0-9]{2}$/u, `${job} runs on ${label}`);
  }
  assert.equal(
    new Set(standard.map(({ label }) => label)).size,
    1,
    `standard jobs use more than one Ubuntu label: ${standard.map(({ job, label }) => `${job}=${label}`).join(', ')}`,
  );
});

// Only the CD workflows assume AWS roles through OIDC (production-web-baseline D-WB4·D-WB5, production-api-baseline
// D-AB12, backoffice-foundation D-BF16); every validation workflow stays without deployment authority.
// web-cd-contract.test.mjs, api-cd-contract.test.mjs and scripts/infra/backoffice-host/backoffice-cd-contract.test.mjs own
// which jobs of each CD workflow hold it.
const DEPLOYMENT_WORKFLOWS = ['web-cd.yml', 'api-cd.yml', 'backoffice-cd.yml'];

test('current workflows validate changes without claiming production deployment authority', () => {
  const workflowDirectory = resolve(repoRoot, '.github/workflows');
  const workflowSource = readdirSync(workflowDirectory)
    .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
    .filter((fileName) => !DEPLOYMENT_WORKFLOWS.includes(fileName))
    .map((fileName) => read(`.github/workflows/${fileName}`))
    .join('\n');
  for (const fileName of DEPLOYMENT_WORKFLOWS) {
    assert.ok(readdirSync(workflowDirectory).includes(fileName), `${fileName} is missing`);
  }

  for (const unsupportedCapability of [
    'aws-actions/configure-aws-credentials',
    'id-token: write',
  ]) {
    assert.ok(
      !workflowSource.includes(unsupportedCapability),
      `unexpected deployment capability: ${unsupportedCapability}`,
    );
  }
});

test('Web CI reuses one production build and preserves bounded browser evidence', () => {
  const webWorkflow = read('.github/workflows/web-ci.yml');
  const playwrightConfig = read('apps/web/playwright.config.ts');
  const preparedCheck = scriptValue(webScripts, 'ci:check');
  const preparedE2e = scriptValue(webScripts, 'ci:e2e');

  assert.equal(occurrences(preparedCheck, 'ci:build'), 1);
  assert.match(preparedE2e, /PLAYWRIGHT_PREBUILT=1/);
  assert.doesNotMatch(preparedE2e, /ci:build/);
  assert.match(
    scriptValue(webScripts, 'ci:standalone:prepare'),
    /prepare-next-standalone\.mjs --web-root=\./,
  );
  assertIncludesAll(playwrightConfig, [
    'usePrebuiltStandalone',
    'standaloneServerCommand',
    'NEXT_PUBLIC_APP_URL=https://ci.dormduri.invalid',
  ]);
  assertIncludesAll(webWorkflow, [
    'run_storybook:',
    'pnpm --dir apps/web ci:storybook:build',
    'pnpm web:sentry:verify-build',
    'if: ${{ failure() && !cancelled() }}',
  ]);
  const nextCache = webWorkflow.slice(
    webWorkflow.indexOf('- name: Restore Next build cache'),
    webWorkflow.indexOf('- name: Install dependencies'),
  );
  assert.match(nextCache, /runner\.os \}\}-\$\{\{ runner\.arch \}\}-next-/u);
  assert.ok(!nextCache.includes('apps/web/src'));
  assert.ok(!webWorkflow.includes('if: ${{ !cancelled() }}'));
  assert.equal(occurrences(webWorkflow, 'if: ${{ failure() && !cancelled() }}'), 2);
  assert.equal(occurrences(webWorkflow, 'SENTRY_AUTH_TOKEN:'), 1);
  assert.equal(occurrences(webWorkflow, 'SENTRY_ARTIFACT_SECRET_SENTINEL:'), 1);
  assert.equal(occurrences(webWorkflow, 'pnpm web:build:prepared'), 1);
  assert.match(playwrightConfig, /workers: process\.env\.CI \? 1 : undefined/);
  assertIncludesAll(playwrightConfig, ["name: 'desktop-chromium'", "name: 'mobile-chromium'"]);

  const staticStep = webWorkflow.slice(
    webWorkflow.indexOf('- name: Web static checks'),
    webWorkflow.indexOf('- name: Save Web TypeScript build info'),
  );
  assert.match(staticStep, /NODE_OPTIONS: --max-old-space-size=4096/u);
});

test('Web CI isolates unit work without duplicating the production build', () => {
  const webWorkflow = read('.github/workflows/web-ci.yml');
  const [coreJob, unitJob] = webWorkflow.split('\n  web-unit:\n');

  assert.ok(coreJob);
  assert.ok(unitJob);
  assertIncludesAll(coreJob, [
    'web-core:',
    'Web static checks',
    'Web production build',
    'Web browser smoke with prebuilt standalone artifact',
  ]);
  assert.ok(!coreJob.includes('Web unit tests'));
  assertIncludesAll(unitJob, ['Web unit tests', 'pnpm web:test:prepared']);
  assert.ok(!unitJob.includes('Web static checks'));
  assert.ok(!unitJob.includes('Web production build'));
  assert.ok(!unitJob.includes('Web browser smoke with prebuilt standalone artifact'));
  assert.equal(occurrences(webWorkflow, 'Web production build'), 1);
});
