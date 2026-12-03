import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { REPO_POLICY_PLAYWRIGHT_CONFIGS } from '../lanes/classify-changes.mjs';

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
// workflow and local action instead of a copied SHA value.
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
    'every workflow and local action must pin the same pnpm/action-setup commit',
  );
}

// The five lane workflows set up pnpm, Node.js and the restored pnpm store through one composite action. Only the
// dev-push cache-warm workflow saves caches (docs/architecture/platform/monorepo-ci.md "Build와 cache 경계"): a pull
// request run restores the caches of its base branch, and a cache it saves is restorable only by re-runs of that pull
// request.
const LANE_WORKFLOWS = ['ci.yml', 'api-ci.yml', 'backoffice-ci.yml', 'web-ci.yml', 'infra-ci.yml'];
const SETUP_ACTION_PATH = '.github/actions/setup-workspace/action.yml';
const SETUP_ACTION_USE = 'uses: ./.github/actions/setup-workspace';
const CACHE_WARM_WORKFLOW = 'cache-warm.yml';
const DEV_REF_CONDITION = "if: ${{ github.ref == 'refs/heads/dev' }}";

// Local composite actions (`.github/actions/<name>/action.yml`); their steps run inside the workflow jobs that use them.
function actionMetadataSources() {
  const directory = resolve(repoRoot, '.github/actions');
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => `.github/actions/${entry.name}/action.yml`)
    .filter((path) => existsSync(resolve(repoRoot, path)))
    .map((path) => read(path));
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
      'pnpm web:test:prepared',
      'pnpm web:build:prepared',
      'pnpm web:e2e:prepared',
    ],
    // The cross-app e2e workspace checks moved to the Cross-app e2e job of ci.yml.
    forbidden: ['pnpm shared:build', 'pnpm e2e:lint:prepared', 'pnpm e2e:typecheck:prepared'],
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
  // The pnpm setup and the frozen install that the orchestrator jobs run come from the shared workspace action.
  assertIncludesAll(read(SETUP_ACTION_PATH), [
    'uses: pnpm/action-setup@',
    'pnpm install --frozen-lockfile',
  ]);
  assertIncludesAll(orchestrator, [
    SETUP_ACTION_USE,
    'formatting_scope: ${{ steps.changes.outputs.formatting_scope }}',
    'formatting_paths: ${{ steps.changes.outputs.formatting_paths_json }}',
    'node scripts/ci/lanes/check-formatting.mjs',
  ]);
  assertIncludesAll(apiWorkflow, ['workflow_call:', SETUP_ACTION_USE]);
  assertIncludesAll(backofficeWorkflow, ['workflow_call:', SETUP_ACTION_USE]);
  assertIncludesAll(webWorkflow, ['workflow_call:', SETUP_ACTION_USE]);
  assertIncludesAll(infraWorkflow, ['workflow_call:', 'permissions:', 'contents: read']);
  assert.ok(!apiWorkflow.includes('pull_request:'));
  assert.ok(!backofficeWorkflow.includes('pull_request:'));
  assert.ok(!webWorkflow.includes('pull_request:'));
  assert.ok(!infraWorkflow.includes('pull_request:'));
});

test('every workflow and local action pins pnpm/action-setup to one full commit SHA with its version comment', () => {
  assertSinglePnpmSetupPin(pnpmSetupPins([workflowSources(), ...actionMetadataSources()]));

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

// The cap covers pnpm bootstrap, Node.js setup, the store restore and the install, which the workspace action runs as one
// step (docs/development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md); the policy and formatting steps keep
// the rest of the job budget.
test('the repository policy gate bounds workspace setup, install included, before policy execution', () => {
  const repositoryPolicyJob = workflowJob(read('.github/workflows/ci.yml'), 'repo_policy');
  const setupAction = read(SETUP_ACTION_PATH);

  assert.match(repositoryPolicyJob, /^    timeout-minutes: 15$/mu);
  assert.match(
    repositoryPolicyJob,
    /- name: Setup workspace\n\s+timeout-minutes: 10\n\s+uses: \.\/\.github\/actions\/setup-workspace$/mu,
  );
  assert.equal(occurrences(repositoryPolicyJob, 'timeout-minutes:'), 2);
  assert.ok(!repositoryPolicyJob.includes('install:'), 'the bounded step installs (default input)');
  assert.match(setupAction, /uses: pnpm\/action-setup@[a-f0-9]{40} # v\d+\.\d+\.\d+$/mu);
  assertIncludesAll(setupAction, ['pnpm install --frozen-lockfile']);
  assertIncludesAll(repositoryPolicyJob, [
    'node scripts/ci/lanes/run-repo-policy.mjs --suite repo-policy',
    'FORMATTING_SCOPE: ${{ needs.classify.outputs.formatting_scope }}',
    'FORMATTING_PATHS: ${{ needs.classify.outputs.formatting_paths }}',
    'node scripts/ci/lanes/check-formatting.mjs',
  ]);
});

test('the classify job installs the root and adds the Nx affected lanes to the classifier lanes', () => {
  const classify = workflowJob(read('.github/workflows/ci.yml'), 'classify');
  assertIncludesAll(classify, [
    'runs-on: ubuntu-slim',
    'fetch-depth: 0',
    SETUP_ACTION_USE,
    'install-filter: .',
    'node scripts/ci/lanes/classify-changes.mjs',
    'e2e: ${{ steps.changes.outputs.e2e }}',
    'affected_failed: ${{ steps.changes.outputs.affected_failed }}',
    'classification_failed: ${{ steps.changes.outputs.classification_failed }}',
  ]);
  for (const saved of ['actions/cache/save', 'actions/cache@'])
    assert.ok(!classify.includes(saved), `classify must not save a cache through ${saved}`);
  // The root install brings pnpm bootstrap into this job, so it keeps the repository policy gate's setup cap and a job
  // budget past it (docs/development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md).
  assert.match(classify, /^    timeout-minutes: 15$/mu);
  assert.match(
    classify,
    /- name: Setup workspace\n\s+timeout-minutes: 10\n\s+uses: \.\/\.github\/actions\/setup-workspace$/mu,
  );
  assert.equal(occurrences(classify, 'timeout-minutes:'), 2);
  // The install filter reaches pnpm only through the shared action.
  assertIncludesAll(read(SETUP_ACTION_PATH), [
    'install-filter:',
    'INSTALL_FILTER: ${{ inputs.install-filter }}',
    'filter=(--filter "$INSTALL_FILTER")',
    'pnpm install --frozen-lockfile "${filter[@]}"',
  ]);
  // On the single-CPU runner, restoring and unpacking the workspace store takes longer than downloading the root's
  // packages, so classify installs the root into an empty store. Every other job that installs still restores.
  assert.match(
    classify,
    /uses: \.\/\.github\/actions\/setup-workspace\n\s+with:\n\s+install-filter: \.\n\s+restore-store: 'false'$/mu,
  );
  assertIncludesAll(read(SETUP_ACTION_PATH), [
    'restore-store:',
    "if: ${{ inputs.install == 'true' && inputs.restore-store == 'true' }}",
  ]);
  const unrestored = workflowFileNames().flatMap((fileName) =>
    workflowJobs(read(`.github/workflows/${fileName}`))
      .filter(({ text }) => text.includes('restore-store:'))
      .map(({ id }) => `${fileName} ${id}`),
  );
  assert.deepEqual(unrestored, ['ci.yml classify']);
});

test('the Cross-app e2e job runs the e2e workspace checks and the browser run when the e2e lane is selected', () => {
  const ci = read('.github/workflows/ci.yml');
  const job = workflowJob(ci, 'e2e');
  assertIncludesAll(job, [
    'name: Cross-app e2e',
    'needs: classify',
    "if: ${{ needs.classify.outputs.e2e == 'true' }}",
    'timeout-minutes:',
    'image: postgres:',
    '- 5432:5432',
    'DATABASE_URL: postgresql://dormduri_dev:dormduri_dev_password@localhost:5432/dormduri?schema=public',
    SETUP_ACTION_USE,
    'prisma migrate deploy --schema prisma/schema.prisma',
    'pnpm backoffice-api:prepare',
    'pnpm e2e:lint:prepared',
    'pnpm e2e:typecheck:prepared',
    'node scripts/ci/lanes/project-graph-boundary.mjs',
    'pnpm backoffice-api:build:prepared',
    'pnpm backoffice-web:build:prepared',
    'pnpm --dir e2e exec playwright install --with-deps --only-shell chromium',
    'pnpm e2e:test',
    'path: e2e/playwright-report',
    'path: e2e/test-results',
  ]);
  // Both upload steps run only after a failure, like the Web and backoffice browser evidence.
  assert.equal(occurrences(job, 'if: ${{ failure() && !cancelled() }}'), 2);
  // The job timeout bounds the preparation; the browser run stops first at the CI globalTimeout of the config.
  const jobMinutes = Number(job.match(/^ {4}timeout-minutes: (\d+)$/mu)?.[1]);
  const playwrightConfig = read('e2e/playwright.config.ts');
  const globalMinutes = Number(
    playwrightConfig.match(/globalTimeout: process\.env\.CI \? (\d+) \* 60_000 : undefined/u)?.[1],
  );
  assert.ok(globalMinutes > 0, 'the e2e config sets a CI-only globalTimeout in minutes');
  assert.ok(jobMinutes > globalMinutes, 'the job timeout must exceed the Playwright globalTimeout');
});

test('the browser jobs install only the Chromium headless shell that the Playwright projects run', () => {
  // Without a `channel`, Playwright runs headless Chromium on the headless shell, and the Desktop Chrome and Pixel 5
  // descriptors set none, so the full Chromium download is not needed. The OS dependencies (--with-deps) stay.
  const installs = {
    'web-ci.yml': 'pnpm --dir apps/web exec playwright install --with-deps --only-shell chromium',
    'ci.yml': 'pnpm --dir e2e exec playwright install --with-deps --only-shell chromium',
    'backoffice-ci.yml':
      'pnpm --dir apps/backoffice-web exec playwright install --with-deps --only-shell chromium',
  };
  for (const [fileName, command] of Object.entries(installs))
    assert.equal(occurrences(read(`.github/workflows/${fileName}`), command), 1, fileName);
  for (const fileName of workflowFileNames()) {
    for (const line of read(`.github/workflows/${fileName}`).split('\n')) {
      if (!line.includes('playwright install')) continue;
      assert.match(
        line,
        / playwright install --with-deps --only-shell chromium$/u,
        `${fileName}: ${line.trim()}`,
      );
    }
  }
  // Every Playwright config; a change to one also runs this repo-policy test (classify-changes.mjs).
  for (const config of REPO_POLICY_PLAYWRIGHT_CONFIGS) {
    const source = read(config);
    assert.match(source, /devices\['(?:Desktop Chrome|Pixel 5)'\]/u, config);
    assert.doesNotMatch(
      source,
      /\bchannel\b|headless: false/u,
      `${config} must keep the headless shell`,
    );
  }
});

test('the Infrastructure static gate runs the infra contract project and the project graph boundary', () => {
  const infraWorkflow = read('.github/workflows/infra-ci.yml');
  const staticJob = infraWorkflow.slice(
    infraWorkflow.indexOf('\n  static:'),
    infraWorkflow.indexOf('\n  runtime-config:'),
  );
  assertIncludesAll(staticJob, [
    'name: Infrastructure static gate',
    'pnpm --dir infra/contract-tests lint && pnpm --dir infra/contract-tests typecheck && pnpm --dir infra/contract-tests test',
    'node scripts/ci/lanes/project-graph-boundary.mjs',
  ]);
  const contractScripts = readPackage('infra/contract-tests/package.json');
  assert.equal(scriptValue(contractScripts, 'lint'), 'eslint');
  assert.equal(scriptValue(contractScripts, 'test'), 'vitest run');
  assert.equal(scriptValue(contractScripts, 'typecheck'), 'tsc -p tsconfig.json --noEmit');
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
  for (const installStep of ['pnpm install', 'pnpm/action-setup', 'cache: pnpm', SETUP_ACTION_USE])
    assert.ok(!agentJob.includes(installStep), `agent workflow gate must not use ${installStep}`);
});

const PULL_REQUEST_CONDITION = "${{ github.event_name == 'pull_request' }}";

function workflowFileNames() {
  return readdirSync(resolve(repoRoot, '.github/workflows'))
    .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
    .sort();
}

function workflowSources() {
  return workflowFileNames()
    .map((fileName) => read(`.github/workflows/${fileName}`))
    .join('\n');
}

// Every job block of a workflow, keyed by job id.
function workflowJobs(source) {
  const jobs = source.slice(source.search(/^jobs:$/mu));
  return [...jobs.matchAll(/^ {2}([A-Za-z0-9_-]+):\n/gmu)].map((match) => ({
    id: match[1],
    text: workflowJob(source, match[1]),
  }));
}

// A step that saves a cache: actions/cache (its post step saves), actions/cache/save, or actions/setup-node with a
// package-manager `cache` input (its post step saves the package manager store).
function cacheSavingSteps(source) {
  return [
    ...[...source.matchAll(/uses: actions\/cache@/gu)].map(() => 'actions/cache'),
    ...[...source.matchAll(/uses: actions\/cache\/save@/gu)].map(() => 'actions/cache/save'),
    ...[...source.matchAll(/^\s+cache:\s*\S/gmu)].map(() => 'setup-node cache input'),
  ];
}

// A job runs pnpm when a non-comment line calls a pnpm command (`pnpm install`, `pnpm web:build:prepared`, ...).
function runsPnpm(jobText) {
  return jobText
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .some((line) => /(?:^|[\s'"])pnpm [a-z-]/u.test(line));
}

// The step block (from its `- name:` line to the next step) that holds `needle`.
function stepBlock(source, needle) {
  const index = source.indexOf(needle);
  assert.notEqual(index, -1, `missing step with ${needle}`);
  const start = source.lastIndexOf('- name:', index);
  const next = source.indexOf('- name:', index);
  return source.slice(start, next === -1 ? source.length : next);
}

// The key and restore-keys lines of the actions/cache/restore step for one cached path.
function restoreKeyLines(source, path) {
  const block = stepBlock(source, `path: ${path}\n`);
  assert.match(
    block,
    /uses: actions\/cache\/restore@/u,
    `${path} must be restored by actions/cache/restore`,
  );
  const restoreKeys = block.match(/restore-keys: \|\n((?: {12}.+\n)+)/u)?.[1] ?? '';
  return {
    key: block.match(/^ +key: (.+)$/mu)?.[1],
    restoreKeys: restoreKeys
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  };
}

test('pull request workflows restore caches without saving them and only the dev cache-warm workflow saves', () => {
  for (const fileName of workflowFileNames().filter((name) => name !== CACHE_WARM_WORKFLOW)) {
    assert.deepEqual(cacheSavingSteps(read(`.github/workflows/${fileName}`)), [], fileName);
  }
  const setupAction = read(SETUP_ACTION_PATH);
  assert.deepEqual(cacheSavingSteps(setupAction), [], SETUP_ACTION_PATH);
  assertIncludesAll(setupAction, [
    'using: composite',
    'uses: actions/cache/restore@',
    'package-manager-cache: false',
    'pnpm-store-path:',
    'pnpm-store-key:',
  ]);

  const cacheWarm = read(`.github/workflows/${CACHE_WARM_WORKFLOW}`);
  assert.ok(cacheSavingSteps(cacheWarm).includes('actions/cache/save'), 'cache-warm must save');
  assert.ok(!cacheSavingSteps(cacheWarm).includes('actions/cache'), 'cache-warm saves explicitly');
});

test('lane workflow jobs that run pnpm set up through the shared workspace action', () => {
  for (const fileName of LANE_WORKFLOWS) {
    const source = read(`.github/workflows/${fileName}`);
    assert.ok(
      !source.includes('pnpm/action-setup'),
      `${fileName} must set up pnpm through ${SETUP_ACTION_PATH}`,
    );
    const pnpmJobs = workflowJobs(source).filter(({ text }) => runsPnpm(text));
    assert.ok(pnpmJobs.length > 0, `${fileName} must run pnpm`);
    for (const { id, text } of pnpmJobs) {
      assert.equal(occurrences(text, SETUP_ACTION_USE), 1, `${fileName} ${id}`);
      assert.ok(
        text.indexOf('uses: actions/checkout@') < text.indexOf(SETUP_ACTION_USE),
        `${fileName} ${id} must check out the repository before the local action`,
      );
    }
  }
  assert.ok(runsPnpm("        run: sh -c 'pnpm web:lint:prepared'"));
  assert.ok(!runsPnpm('          echo "- pnpm_store_cache_hit: true"'));
  assert.ok(!runsPnpm('      # pnpm install runs elsewhere'));
});

test('the cache-warm workflow saves each cache family only from dev pushes and prunes only from the newest dev run', () => {
  const cacheWarm = read(`.github/workflows/${CACHE_WARM_WORKFLOW}`);
  const webWorkflow = read('.github/workflows/web-ci.yml');
  const trigger = cacheWarm.slice(
    cacheWarm.indexOf('\non:\n'),
    cacheWarm.search(/^permissions:/mu),
  );

  assert.match(trigger, /^ {2}push:\n {4}branches:\n {6}- dev\n {4}paths:\n/mu);
  assert.match(trigger, /^ {2}workflow_dispatch:$/mu);
  assert.doesNotMatch(cacheWarm, /pull_request/u);
  assert.match(cacheWarm, /^concurrency:\n {2}group: .+\n {2}cancel-in-progress: false$/mu);
  // The group carries the ref, so a manual run on another branch cannot replace a pending dev run.
  assert.match(cacheWarm, /^ {2}group: cache-warm-\$\{\{ github\.ref \}\}$/mu);
  const jobs = workflowJobs(cacheWarm);
  assert.deepEqual(
    jobs.map(({ id }) => id),
    ['warm', 'prune'],
  );
  for (const { id, text } of jobs)
    assert.ok(text.includes(DEV_REF_CONDITION), `${id} must run only on dev`);

  // Every input that a saved key hashes is a push path, so a dev push that changes a key runs the workflow.
  const paths = [...trigger.matchAll(/^ {6}- (.+)$/gmu)].map((match) => match[1]);
  const hashed = [...cacheWarm.matchAll(/hashFiles\(([^)]*)\)/gu)].flatMap((match) =>
    [...match[1].matchAll(/'([^']+)'/gu)].map((literal) => literal[1]),
  );
  assert.ok(hashed.length > 0);
  for (const input of hashed) assert.ok(paths.includes(input), `push paths must include ${input}`);
  assertIncludesAll(trigger, [
    SETUP_ACTION_PATH.replace('action.yml', '**'),
    `.github/workflows/${CACHE_WARM_WORKFLOW}`,
  ]);

  // The pnpm store path and key come from the shared action, so restore and save use one rule.
  const warm = jobs.find(({ id }) => id === 'warm').text;
  assert.equal(occurrences(warm, SETUP_ACTION_USE), 1);
  assert.ok(warm.indexOf('uses: actions/checkout@') < warm.indexOf(SETUP_ACTION_USE));
  const pnpmSave = stepBlock(warm, 'path: ${{ steps.setup.outputs.pnpm-store-path }}\n');
  assert.match(pnpmSave, /uses: actions\/cache\/save@/u);
  assert.match(pnpmSave, /key: \$\{\{ steps\.setup\.outputs\.pnpm-store-key \}\}$/mu);
  assert.match(
    warm,
    /uses: \.\/\.github\/actions\/setup-workspace\n\s+with:\n\s+restore-prefix: 'false'$/mu,
  );

  // The Next and Web TypeScript caches use the Web gate's keys; each save takes its restore step's primary key.
  for (const path of ['apps/web/.next/cache', 'apps/web/*.tsbuildinfo']) {
    assert.deepEqual(restoreKeyLines(cacheWarm, path), restoreKeyLines(webWorkflow, path), path);
  }
  assertIncludesAll(warm, [
    'key: ${{ steps.next-cache.outputs.cache-primary-key }}',
    'key: ${{ steps.web-tsc-cache.outputs.cache-primary-key }}',
    'pnpm web:typecheck:prepared',
    'pnpm web:build:prepared',
  ]);
  // The caches come from the Web gate's build inputs: the same job environment and the same step environment for the
  // typecheck and the production build.
  const jobEnv = (job) => job.match(/^ {4}env:\n((?: {6}\S.*\n)+)/mu)?.[1];
  const webCore = workflowJob(webWorkflow, 'web-core');
  assert.ok(jobEnv(webCore), 'the Web gate job environment must be found');
  assert.equal(
    jobEnv(warm),
    jobEnv(webCore),
    'cache-warm must build with the Web gate job environment',
  );
  for (const stepEnv of [
    'NODE_OPTIONS: --max-old-space-size=4096',
    'SENTRY_AUTH_TOKEN: sentry-ci-secret-must-not-ship',
  ]) {
    assert.ok(webCore.includes(stepEnv) && warm.includes(stepEnv), stepEnv);
  }

  const prune = jobs.find(({ id }) => id === 'prune').text;
  assertIncludesAll(prune, [
    'needs: warm',
    'actions: write',
    'node scripts/ci/performance/github-actions-cache-prune.mjs',
  ]);
  assert.ok(!runsPnpm(prune), 'the prune job installs no packages');
  assert.ok(!warm.includes('actions: write'), 'only the prune job may delete caches');
});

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
  for (const installStep of ['pnpm install', 'pnpm/action-setup', 'cache: pnpm', SETUP_ACTION_USE])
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
  const needs = [...summary.matchAll(/^      - ([a-z0-9_]+)$/gmu)].map((match) => match[1]);
  assert.ok(needs.includes('agent_workflow'), 'ci-summary must wait for agent_workflow');
  assert.ok(needs.includes('e2e'), 'ci-summary must wait for the Cross-app e2e job');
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

  // The install stage runs inside the workspace action with the job's timing scope; the action times the install only
  // for a non-empty scope, so each job names its own scope (the --scope value each job used before the action).
  assert.ok(read(SETUP_ACTION_PATH).includes('--stage=install -- '));
  const installScopes = { api: 'Backoffice', web: 'BackofficeWeb' };
  for (const [name, job] of Object.entries(jobs)) {
    assert.match(
      job,
      new RegExp(`^ +install-timing-scope: ${installScopes[name]}$`, 'mu'),
      `${name}: install timing scope`,
    );
    assertIncludesAll(job, [
      'pnpm --dir packages/database exec prisma migrate deploy --schema prisma/schema.prisma',
      SETUP_ACTION_USE,
      // The `--` after the stage name keeps one stage from matching another that starts with it (`storybook`).
      ...stages[name].filter((stage) => stage !== 'install').map((stage) => `--stage=${stage} -- `),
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

  // The install stage is timed inside the workspace action with each job's scope.
  assert.ok(
    read(SETUP_ACTION_PATH).includes(
      'run-timed-command.mjs --scope="$INSTALL_TIMING_SCOPE" --stage=install',
    ),
  );
  assertIncludesAll(apiWorkflow, [
    'run-timed-command.mjs',
    'install-timing-scope: API',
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
    'apps/web/*.tsbuildinfo',
    '${{ runner.os }}-${{ runner.arch }}-web-tsc-',
  ]);
  // Pull request runs restore the build info; the dev cache-warm workflow saves it.
  assert.ok(!webWorkflow.includes('Save Web TypeScript build info'));
  const cacheWarm = read(`.github/workflows/${CACHE_WARM_WORKFLOW}`);
  assertIncludesAll(cacheWarm, [
    'Save Web TypeScript build info',
    'apps/web/*.tsbuildinfo',
    '${{ runner.os }}-${{ runner.arch }}-web-tsc-',
  ]);
  assert.ok(!cacheWarm.includes('apps/api/dist/.tsbuildinfo'));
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
// which jobs of each CD workflow hold it. The deploy workflow only calls them: its calling jobs grant `id-token: write` to
// the called CD and it assumes no role itself (scripts/infra/deploy/deploy-workflow-contract.test.mjs).
const DEPLOYMENT_WORKFLOWS = ['web-cd.yml', 'api-cd.yml', 'backoffice-cd.yml'];
const CALLING_WORKFLOWS = ['deploy.yml'];

test('current workflows validate changes without claiming production deployment authority', () => {
  const workflowDirectory = resolve(repoRoot, '.github/workflows');
  const workflowSource = readdirSync(workflowDirectory)
    .filter((fileName) => fileName.endsWith('.yml') || fileName.endsWith('.yaml'))
    .filter((fileName) => ![...DEPLOYMENT_WORKFLOWS, ...CALLING_WORKFLOWS].includes(fileName))
    .map((fileName) => read(`.github/workflows/${fileName}`))
    .join('\n');
  for (const fileName of [...DEPLOYMENT_WORKFLOWS, ...CALLING_WORKFLOWS]) {
    assert.ok(readdirSync(workflowDirectory).includes(fileName), `${fileName} is missing`);
  }
  for (const fileName of CALLING_WORKFLOWS) {
    const source = read(`.github/workflows/${fileName}`);
    assert.ok(!source.includes('aws-actions/configure-aws-credentials'), fileName);
    const callers = source
      .split(/^ {2}(?=[a-z][a-z0-9_-]*:$)/mu)
      .filter((job) => job.includes('id-token: write'));
    assert.ok(callers.length > 0, fileName);
    for (const job of callers)
      assert.match(
        job,
        /^ {4}uses: \.\/\.github\/workflows\/[a-z-]+-cd\.yml$/mu,
        `${fileName}: ${job.slice(0, job.indexOf(':'))}`,
      );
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
  const nextCacheStart = webWorkflow.indexOf('- name: Restore Next build cache');
  const nextCacheEnd = webWorkflow.indexOf('- name: Restore Web TypeScript build info');
  assert.ok(nextCacheStart !== -1 && nextCacheEnd > nextCacheStart);
  const nextCache = webWorkflow.slice(nextCacheStart, nextCacheEnd);
  assert.equal(occurrences(nextCache, '- name:'), 1, 'the slice holds only the Next cache step');
  assert.match(nextCache, /runner\.os \}\}-\$\{\{ runner\.arch \}\}-next-/u);
  assert.ok(!nextCache.includes('apps/web/src'));
  assert.ok(!webWorkflow.includes('if: ${{ !cancelled() }}'));
  assert.equal(occurrences(webWorkflow, 'if: ${{ failure() && !cancelled() }}'), 2);
  assert.equal(occurrences(webWorkflow, 'SENTRY_AUTH_TOKEN:'), 1);
  assert.equal(occurrences(webWorkflow, 'SENTRY_ARTIFACT_SECRET_SENTINEL:'), 1);
  assert.equal(occurrences(webWorkflow, 'pnpm web:build:prepared'), 1);
  assert.match(playwrightConfig, /workers: process\.env\.CI \? 1 : undefined/);
  assertIncludesAll(playwrightConfig, ["name: 'desktop-chromium'", "name: 'mobile-chromium'"]);

  const staticStart = webWorkflow.indexOf('- name: Web static checks');
  const staticEnd = webWorkflow.indexOf('- name: Web production build');
  assert.ok(staticStart !== -1 && staticEnd > staticStart);
  const staticStep = webWorkflow.slice(staticStart, staticEnd);
  assert.equal(occurrences(staticStep, '- name:'), 1, 'the slice holds only the static step');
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
