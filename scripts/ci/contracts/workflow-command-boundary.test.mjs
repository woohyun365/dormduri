import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import { loadProjectGraph } from '../lanes/affected-projects.mjs';
import { rowsForTask, rowsForTasks } from '../lanes/ci-plan.mjs';
import { CI_TARGETS, PROFILES, ciTasks } from '../lanes/ci-targets.mjs';
import { SCHEMA_COMMAND, nxCalls, rowSteps, taskDependencies } from '../lanes/run-ci-row.mjs';
import { ciTaskCommands } from '../lanes/test-ownership.mjs';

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

// The Monorepo CI jobs set up pnpm, Node.js and the restored pnpm store through one composite action. Only the
// dev-push cache-warm workflow saves caches (docs/architecture/platform/monorepo-ci.md "Build와 cache 경계"): a pull
// request run restores the caches of its base branch, and a cache it saves is restorable only by re-runs of that pull
// request.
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

// The CI rows (scripts/ci/lanes/ci-plan.mjs) replace the lane workflows: a row prepares its runner once and then runs its
// CI targets, whose commands are the projects' preparation-free `ci:*` scripts. These tests keep what the lane workflow
// tests held: one preparation per runner, the schema before TypedSQL, prepared capabilities only, timing evidence.
const fullRows = Object.fromEntries(rowsForTasks(ciTasks()).map((row) => [row.id, row]));
const graph = loadProjectGraph({ cwd: repoRoot });
const taskCommands = Object.fromEntries(
  ciTaskCommands(repoRoot, graph, CI_TARGETS).map(({ id, command }) => [id, command]),
);

test('each row prepares its runner once, migrates the schema first and runs preparation-free CI scripts', () => {
  for (const row of Object.values(fullRows)) {
    const steps = rowSteps(row, 'prepare');
    assert.equal(new Set(row.prepare).size, row.prepare.length, `${row.id}: one preparation each`);
    if (row.schema) {
      assert.deepEqual(steps[0], ['schema', ...SCHEMA_COMMAND], `${row.id}: schema first`);
      assert.ok(steps.length > 1, `${row.id}: TypedSQL generation follows the schema`);
    } else assert.ok(!steps.some(([stage]) => stage === 'schema'), row.id);
    // The API preparations build the shared libraries, so no row builds them twice.
    if (row.prepare.some((command) => /api:prepare$/u.test(command)))
      assert.ok(!row.prepare.includes('pnpm shared:build'), `${row.id}: no second shared build`);
  }
  assert.deepEqual(
    SCHEMA_COMMAND.join(' '),
    'pnpm --dir packages/database exec prisma migrate deploy --schema prisma/schema.prisma',
  );
  assert.deepEqual(fullRows.api.prepare, ['pnpm api:prepare']);
  assert.deepEqual(fullRows['backoffice-api'].prepare, ['pnpm backoffice-api:prepare']);
  assert.deepEqual(fullRows['backoffice-web'].prepare, ['pnpm backoffice-api:prepare']);
  assert.deepEqual(fullRows.web.prepare, ['pnpm shared:build']);
  for (const [task, command] of Object.entries(taskCommands))
    assert.doesNotMatch(
      command,
      /\bci:prepare\b|\bshared:build\b|\bprisma:generate\b|:prepare\b/u,
      task,
    );
  // The schema diff checks the migrated public schema against the Prisma schema.
  assert.match(
    taskCommands['api:ci:schema-diff'],
    /prisma migrate diff --from-config-datasource --to-schema prisma\/schema\.prisma --exit-code/u,
  );
});

test('the monorepo workflow plans rows on every pull request and push and always produces a fail-closed summary', () => {
  const orchestrator = read('.github/workflows/ci.yml');
  assertIncludesAll(orchestrator, [
    'pull_request:',
    'push:',
    'node scripts/ci/lanes/ci-plan.mjs',
    'node scripts/ci/lanes/run-ci-row.mjs prepare',
    'node scripts/ci/lanes/run-ci-row.mjs targets',
    'node scripts/ci/lanes/ci-summary.mjs',
    'CI summary',
    'if: ${{ always() }}',
  ]);
  // Owner CI-Q6: every dev push runs every row (ci-plan.mjs planMode), as does a main push's plan.
  assert.match(orchestrator, /push:\s*\n\s*branches:\s*\n\s*- main\n\s*- dev\n/u);
  // The pnpm setup and the frozen install that the jobs run come from the shared workspace action.
  assertIncludesAll(read(SETUP_ACTION_PATH), [
    'uses: pnpm/action-setup@',
    'pnpm install --frozen-lockfile',
  ]);
  const governance = workflowJob(orchestrator, 'governance');
  assertIncludesAll(governance, [
    SETUP_ACTION_USE,
    'FORMATTING_SCOPE: ${{ needs.plan.outputs.formatting_scope }}',
    'FORMATTING_PATHS: ${{ needs.plan.outputs.formatting_paths }}',
  ]);
  assert.equal(taskCommands['ci-tooling:ci:format'], 'node scripts/ci/lanes/check-formatting.mjs');
  assert.equal(
    taskCommands['ci-tooling:ci:test'],
    'node scripts/ci/lanes/run-repo-policy.mjs --suite repo-policy --directory scripts/ci',
  );
  assert.equal(
    taskCommands['agent-workflow:ci:test'],
    'node scripts/ci/lanes/run-repo-policy.mjs --suite agent-workflow',
  );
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
// step (docs/development/troubleshooting/ci/repository-policy-pnpm-setup-timeout.md); the policy and formatting targets
// keep the rest of the job budget.
test('the governance job bounds workspace setup, install included, before the policy targets', () => {
  const governance = workflowJob(read('.github/workflows/ci.yml'), 'governance');
  const setupAction = read(SETUP_ACTION_PATH);
  assert.match(governance, /^ {4}timeout-minutes: 20$/mu);
  assert.match(
    governance,
    /- name: Setup workspace\n\s+id: setup\n\s+if: \$\{\{ matrix\.row\.install != 'none' \}\}\n\s+timeout-minutes: 10\n\s+uses: \.\/\.github\/actions\/setup-workspace$/mu,
  );
  assert.equal(occurrences(governance, 'timeout-minutes:'), 2);
  assert.match(setupAction, /uses: pnpm\/action-setup@[a-f0-9]{40} # v\d+\.\d+\.\d+$/mu);
  assertIncludesAll(setupAction, ['pnpm install --frozen-lockfile']);
});

test('the plan job installs only the root and plans every profile row', () => {
  const plan = workflowJob(read('.github/workflows/ci.yml'), 'plan');
  assertIncludesAll(plan, [
    'runs-on: ubuntu-slim',
    'fetch-depth: 0',
    SETUP_ACTION_USE,
    'install-filter: .',
    'node scripts/ci/lanes/ci-plan.mjs',
    'mode: ${{ steps.plan.outputs.mode }}',
    'fail_open: ${{ steps.plan.outputs.fail_open }}',
    'pull_request_rows: ${{ steps.plan.outputs.pull_request_rows_json }}',
    ...PROFILES.flatMap((profile) => [
      `${profile}_rows: \${{ steps.plan.outputs.${profile}_rows }}`,
      `${profile}_count: \${{ steps.plan.outputs.${profile}_count }}`,
    ]),
  ]);
  for (const saved of ['actions/cache/save', 'actions/cache@'])
    assert.ok(!plan.includes(saved), `plan must not save a cache through ${saved}`);
  // The root install brings pnpm bootstrap into this job, so it keeps the setup cap and a job budget past it.
  assert.match(plan, /^ {4}timeout-minutes: 15$/mu);
  assert.match(
    plan,
    /- name: Setup workspace\n\s+timeout-minutes: 10\n\s+uses: \.\/\.github\/actions\/setup-workspace$/mu,
  );
  assert.equal(occurrences(plan, 'timeout-minutes:'), 2);
  assertIncludesAll(read(SETUP_ACTION_PATH), [
    'install-filter:',
    'INSTALL_FILTER: ${{ inputs.install-filter }}',
    'filter=(--filter "$INSTALL_FILTER")',
    'pnpm install --frozen-lockfile "${filter[@]}"',
  ]);
  // On the single-CPU runner, restoring and unpacking the workspace store takes longer than downloading the root's
  // packages, so the plan installs the root into an empty store. Every other job that installs still restores.
  assert.match(
    plan,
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
  assert.deepEqual(unrestored, ['ci.yml plan']);
});

test('each profile job runs its matrix rows with the services and setup its profile needs', () => {
  const ci = read('.github/workflows/ci.yml');
  for (const profile of PROFILES) {
    const job = workflowJob(ci, profile);
    assertIncludesAll(job, [
      'needs: plan',
      `if: \${{ needs.plan.outputs.${profile}_count != '0' }}`,
      'fail-fast: false',
      `row: \${{ fromJSON(needs.plan.outputs.${profile}_rows) }}`,
      'CI_ROW: ${{ toJSON(matrix.row) }}',
      'node scripts/ci/lanes/run-ci-row.mjs targets',
      'timeout-minutes:',
    ]);
    assert.equal(occurrences(job, SETUP_ACTION_USE), 1, `${profile}: one workspace setup`);
    assert.ok(job.indexOf('uses: actions/checkout@') < job.indexOf(SETUP_ACTION_USE), profile);
    const postgres = ['db', 'browser'].includes(profile);
    assert.equal(occurrences(job, 'services:'), postgres ? 1 : 0, `${profile}: PostgreSQL service`);
    if (postgres)
      assertIncludesAll(job, [
        'image: postgres:',
        '- 5432:5432',
        'DATABASE_URL: postgresql://dormduri_dev:dormduri_dev_password@localhost:5432/dormduri?schema=public',
        'node scripts/ci/lanes/run-ci-row.mjs prepare',
      ]);
  }
  // Only the browser job installs Playwright, after the row's preparation and before its targets.
  const browser = workflowJob(ci, 'browser');
  assert.ok(
    browser.indexOf('run-ci-row.mjs prepare') < browser.indexOf('run-ci-row.mjs browsers') &&
      browser.indexOf('run-ci-row.mjs browsers') < browser.indexOf('run-ci-row.mjs targets'),
  );
  for (const profile of PROFILES.filter((name) => name !== 'browser'))
    assert.ok(!workflowJob(ci, profile).includes('run-ci-row.mjs browsers'), profile);
});

test('the e2e row runs the e2e workspace checks and the browser run on the built backoffice apps', () => {
  const row = fullRows.e2e;
  assert.equal(row.profile, 'browser');
  assert.equal(row.schema, true);
  assert.deepEqual(row.prepare, ['pnpm backoffice-api:prepare']);
  assert.deepEqual(row.browsers, ['e2e']);
  assert.deepEqual([...row.tasks].sort(), [
    'e2e:ci:graph-boundary',
    'e2e:ci:lint',
    'e2e:ci:test',
    'e2e:ci:typecheck',
  ]);
  assert.deepEqual(graph.nodes.e2e.data.targets['ci:test'].dependsOn, [
    { projects: ['backoffice-api', 'backoffice-web'], target: 'ci:build' },
  ]);
  assert.equal(
    taskCommands['e2e:ci:graph-boundary'],
    'node scripts/ci/lanes/project-graph-boundary.mjs',
  );
  // Both upload steps run only after a failure, like the Web and backoffice browser evidence.
  const browser = workflowJob(read('.github/workflows/ci.yml'), 'browser');
  assertIncludesAll(browser, [
    'path: ${{ matrix.row.browsers[0] }}/playwright-report',
    'path: ${{ matrix.row.browsers[0] }}/test-results',
  ]);
  assert.equal(occurrences(browser, 'if: ${{ failure() && !cancelled() }}'), 2);
  // The journey path below starts with the failure path, so the failure path is read to the end of its line.
  assert.match(browser, /^ +path: \$\{\{ matrix\.row\.browsers\[0\] \}\}\/test-results$/mu);
  // The operations journeys keep what a passing run recorded, for the Owner to watch; a green row without it fails.
  const recordings = stepBlock(browser, 'path: ${{ matrix.row.browsers[0] }}/test-results-ops');
  assertIncludesAll(recordings, [
    "if: ${{ always() && !cancelled() && matrix.row.id == 'e2e-operations' }}",
    'name: ${{ matrix.row.id }}-ops-journey-recordings',
    "if-no-files-found: ${{ job.status == 'success' && 'error' || 'ignore' }}",
    'retention-days: 7',
  ]);
  // The job timeout bounds the preparation; the browser run stops first at the CI globalTimeout of the config.
  const jobMinutes = Number(browser.match(/^ {4}timeout-minutes: (\d+)$/mu)?.[1]);
  const globalMinutes = Number(
    read('e2e/playwright.config.ts').match(
      /globalTimeout: process\.env\.CI \? (\d+) \* 60_000 : undefined/u,
    )?.[1],
  );
  assert.ok(globalMinutes > 0, 'the e2e config sets a CI-only globalTimeout in minutes');
  assert.ok(jobMinutes > globalMinutes, 'the job timeout must exceed the Playwright globalTimeout');
});

test('the browser rows install only the Chromium headless shell that the Playwright projects run', () => {
  // Without a `channel`, Playwright runs headless Chromium on the headless shell, and the Desktop Chrome and Pixel 5
  // descriptors set none, so the full Chromium download is not needed. The OS dependencies (--with-deps) stay.
  for (const row of Object.values(fullRows))
    for (const [, ...command] of rowSteps(row, 'browsers'))
      assert.match(
        command.join(' '),
        / playwright install --with-deps --only-shell chromium$/u,
        row.id,
      );
  assert.deepEqual(fullRows.web.browsers, []);
  for (const id of ['web-browser-1-of-2', 'web-browser-2-of-2'])
    assert.deepEqual(fullRows[id].browsers, ['apps/web'], id);
  for (const id of ['backoffice-web', 'backoffice-web-storybook'])
    assert.deepEqual(fullRows[id].browsers, ['apps/backoffice-web'], id);
  for (const fileName of workflowFileNames())
    assert.ok(!read(`.github/workflows/${fileName}`).includes('playwright install'), fileName);
  // Every Playwright config; a change to one also runs this repository policy test (nx.json productTestReads).
  const configs = JSON.parse(read('nx.json'))
    .namedInputs.productTestReads.map((entry) => entry.replace('{workspaceRoot}/', ''))
    .filter((path) => /playwright/u.test(path));
  assert.ok(configs.length >= 5);
  for (const config of configs) {
    const source = read(config);
    assert.match(source, /devices\['(?:Desktop Chrome|Pixel 5)'\]/u, config);
    assert.doesNotMatch(
      source,
      /\bchannel\b|headless: false/u,
      `${config} must keep the headless shell`,
    );
  }
});

test('the infra package, the infra components and the project graph boundary run as their own targets', () => {
  assert.equal(taskCommands['infra:ci:lint'], 'eslint');
  assert.equal(taskCommands['infra:ci:typecheck'], 'tsc -p tsconfig.json --noEmit');
  // Each infra component's test target runs its own Vitest project from the infra package directory.
  for (const component of [
    'user-host',
    'backoffice-host',
    'observability',
    'aws',
    'database',
    'rehearsal',
    'release',
    'tooling',
    'load-test',
  ])
    assert.equal(taskCommands[`infra-${component}:ci:test`], `vitest run --project ${component}`);
  const contractScripts = readPackage('infra/package.json');
  assert.equal(scriptValue(contractScripts, 'lint'), 'eslint');
  assert.equal(scriptValue(contractScripts, 'test'), 'vitest run');
  assert.equal(scriptValue(contractScripts, 'typecheck'), 'tsc -p tsconfig.json --noEmit');
});

test('the agent workflow row runs the agent suite without pnpm or installed packages', () => {
  const row = fullRows['agent-workflow'];
  assert.equal(row.profile, 'governance');
  assert.equal(row.install, 'none');
  const governance = workflowJob(read('.github/workflows/ci.yml'), 'governance');
  const nodeOnly = stepBlock(governance, "if: ${{ matrix.row.install == 'none' }}")
    .split('\n')
    .filter((line) => !/^\s*#/u.test(line))
    .join('\n');
  assertIncludesAll(nodeOnly, ['uses: actions/setup-node@', "node-version: '26'"]);
  for (const installStep of ['pnpm', 'cache:', SETUP_ACTION_USE])
    assert.ok(!nodeOnly.includes(installStep), `the agent row setup must not use ${installStep}`);
  assert.match(
    stepBlock(governance, SETUP_ACTION_USE),
    /if: \$\{\{ matrix\.row\.install != 'none' \}\}/u,
  );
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

test('Monorepo CI jobs that run pnpm set up through the shared workspace action', () => {
  const source = read('.github/workflows/ci.yml');
  assert.ok(
    !source.includes('pnpm/action-setup'),
    `ci.yml must set up pnpm through ${SETUP_ACTION_PATH}`,
  );
  const pnpmJobs = workflowJobs(source).filter(({ text }) => text.includes(SETUP_ACTION_USE));
  assert.deepEqual(
    pnpmJobs.map(({ id }) => id),
    ['plan', ...PROFILES],
  );
  for (const { id, text } of pnpmJobs) {
    assert.equal(occurrences(text, SETUP_ACTION_USE), 1, id);
    assert.ok(
      text.indexOf('uses: actions/checkout@') < text.indexOf(SETUP_ACTION_USE),
      `${id} must check out the repository before the local action`,
    );
  }
  for (const { id, text } of workflowJobs(source).filter(
    ({ text }) => !text.includes(SETUP_ACTION_USE),
  ))
    assert.ok(!runsPnpm(text), `${id} runs pnpm without the workspace action`);
  assert.ok(runsPnpm("        run: sh -c 'pnpm web:lint:prepared'"));
  assert.ok(!runsPnpm('          echo "- pnpm_store_cache_hit: true"'));
  assert.ok(!runsPnpm('      # pnpm install runs elsewhere'));
});

test('the cache-warm workflow saves each cache family only from dev pushes and prunes only from the newest dev run', () => {
  const cacheWarm = read(`.github/workflows/${CACHE_WARM_WORKFLOW}`);
  const ci = read('.github/workflows/ci.yml');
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

  // The Next and Web TypeScript caches use the Web row's keys in both jobs it can run in; each save takes its restore
  // step's primary key.
  for (const path of ['apps/web/.next/cache', 'apps/web/*.tsbuildinfo']) {
    for (const profile of ['static', 'browser'])
      assert.deepEqual(
        restoreKeyLines(cacheWarm, path),
        restoreKeyLines(workflowJob(ci, profile), path),
        `${profile}: ${path}`,
      );
  }
  assertIncludesAll(warm, [
    'key: ${{ steps.next-cache.outputs.cache-primary-key }}',
    'key: ${{ steps.web-tsc-cache.outputs.cache-primary-key }}',
    'pnpm web:typecheck:prepared',
    'pnpm web:build:prepared',
  ]);
  // The caches come from the Web row's build inputs: the job environment is the Web environment (WEB_ENV in
  // ci-plan.mjs), the production build step adds the row's Sentry token and the typecheck step the typecheck target heap.
  const jobEnv = Object.fromEntries(
    [
      ...(warm.match(/^ {4}env:\n((?: {6}\S.*\n)+)/mu)?.[1] ?? '').matchAll(
        /^ {6}([A-Z_]+): (.+)$/gmu,
      ),
    ].map((match) => [match[1], match[2].replace(/^'(.*)'$/u, '$1')]),
  );
  assert.ok(Object.keys(jobEnv).length >= 6, 'the cache-warm job environment must be found');
  for (const [name, value] of Object.entries(jobEnv))
    assert.equal(fullRows.web.env[name], value, name);
  assert.ok(warm.includes(`SENTRY_AUTH_TOKEN: ${fullRows.web.env.SENTRY_AUTH_TOKEN}`));
  assert.ok(
    warm.includes(`NODE_OPTIONS: ${fullRows.web.targetEnv['ci:typecheck'].NODE_OPTIONS}`),
    'the typecheck step heap is the Web row typecheck target heap',
  );
  assert.equal(
    Object.keys(fullRows.web.env)
      .filter((name) => !Object.hasOwn(jobEnv, name))
      .sort()
      .join(' '),
    'SENTRY_ARTIFACT_SECRET_SENTINEL SENTRY_AUTH_TOKEN',
  );

  const prune = jobs.find(({ id }) => id === 'prune').text;
  assertIncludesAll(prune, [
    'needs: warm',
    'actions: write',
    'node scripts/ci/performance/github-actions-cache-prune.mjs',
  ]);
  assert.ok(!runsPnpm(prune), 'the prune job installs no packages');
  assert.ok(!warm.includes('actions: write'), 'only the prune job may delete caches');
});

test('the lifecycle gate reads every pull request without waiting for the plan', () => {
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
    'the lifecycle gate must not wait for the plan',
  );
  assert.ok(!lifecycleJob.includes('needs.plan'), 'the lifecycle gate must not read plan outputs');
  for (const installStep of ['pnpm install', 'pnpm/action-setup', 'cache: pnpm', SETUP_ACTION_USE])
    assert.ok(!lifecycleJob.includes(installStep), `lifecycle gate must not use ${installStep}`);
  assert.ok(
    !workflowSources().includes('github.event.pull_request.body'),
    'workflows must read the pull request body through the API, not an expression',
  );
});

// The summary needs the plan, every profile job and the lifecycle gate. A profile job is judged by the plan's row count
// for it (ci-workflow.test.mjs evaluates the job conditions) and the lifecycle gate by its own event condition, so a
// skipped job that should have run fails the summary (ci-summary.test.mjs).
test('the CI summary fails closed for every job it waits for', () => {
  const ci = read('.github/workflows/ci.yml');
  const summary = workflowJob(ci, 'ci-summary');
  const needs = [...summary.matchAll(/^ {6}- ([a-z0-9_]+)$/gmu)].map((match) => match[1]);
  assert.deepEqual(needs, ['plan', ...PROFILES, 'lifecycle_gate']);
  assertIncludesAll(summary, [
    'PLAN_RESULT: ${{ needs.plan.result }}',
    'LIFECYCLE_GATE_RESULT: ${{ needs.lifecycle_gate.result }}',
    `LIFECYCLE_GATE_SELECTED: ${PULL_REQUEST_CONDITION}`,
    'actions: read',
  ]);
  assert.equal(
    workflowJob(ci, 'lifecycle_gate').match(/^ {4}if: (.+)$/mu)?.[1],
    PULL_REQUEST_CONDITION,
  );
});

test('infrastructure checks separate static and container-backed validation', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.equal(CI_TARGETS['infra-tooling']['ci:check:static'].profile, 'static');
  assert.equal(CI_TARGETS['infra-tooling']['ci:check:runtime'].profile, 'container');
  assert.equal(
    taskCommands['infra-tooling:ci:check:runtime'],
    'node infra/tooling/scripts/check/run.mjs --runtime',
  );
  assert.match(
    taskCommands['infra-tooling:ci:check:static'],
    /infra\/tooling\/scripts\/check\/run\.mjs --static-checks$/u,
  );
  assert.match(
    scriptValue(rootScripts, 'infra:check'),
    /infra\/tooling\/scripts\/check\/run\.mjs$/u,
  );
  assert.match(
    scriptValue(rootScripts, 'infra:check:static'),
    /infra\/tooling\/scripts\/check\/run\.mjs --static$/u,
  );
  assert.match(
    scriptValue(rootScripts, 'infra:check:runtime'),
    /infra\/tooling\/scripts\/check\/run\.mjs --runtime$/u,
  );
  assert.ok(!ci.includes('secrets.'));
  for (const profile of ['static', 'container']) {
    const job = workflowJob(ci, profile);
    assertIncludesAll(job, [
      'KNU_ARTIFACTS_DIR=$RUNNER_TEMP/dormduri-artifacts',
      '>> "$GITHUB_ENV"',
      'runner.temp',
      'retention-days: 7',
    ]);
    assert.ok(!job.includes('KNU_ARTIFACTS_DIR: ${{ runner.temp }}'));
  }
  // An infrastructure check that ran must leave its evidence: each upload runs when the row holds that check and fails
  // when the file is missing.
  const evidence = {
    'infra-static-evidence': ['static', 'container', 'infra-tooling:ci:check:static'],
    'infra-runtime-config-evidence': ['container', 'infra-tooling:ci:check:runtime'],
  };
  for (const [name, entries] of Object.entries(evidence)) {
    const task = entries.at(-1);
    for (const profile of entries.slice(0, -1)) {
      const upload = stepBlock(workflowJob(ci, profile), `name: ${name}`);
      assert.match(
        upload,
        new RegExp(
          `if: \\$\\{\\{ always\\(\\) && !cancelled\\(\\) && contains\\(matrix\\.row\\.tasks, '${task}'\\) \\}\\}`,
          'u',
        ),
        `${profile} ${name}`,
      );
      assert.match(upload, /if-no-files-found: error$/mu, `${profile} ${name}`);
    }
  }
});

test('API integration shards own isolated runners and PostgreSQL services', () => {
  for (const shard of ['1/3', '2/3', '3/3']) {
    const row = fullRows[`api-integration-${shard.replace('/', '-of-')}`];
    assert.equal(row.profile, 'db');
    assert.deepEqual(row.tasks, ['api:ci:test:integration:shard']);
    assert.deepEqual(row.env, {
      DORMDURI_API_INTEGRATION_DATABASE_ROLES: 'separated',
      DORMDURI_API_INTEGRATION_SHARD: shard,
    });
  }
  assert.ok(!fullRows.api.tasks.includes('api:ci:test:integration:shard'));
  assert.match(
    taskCommands['api:ci:test:integration:shard'],
    /--shard=\$\{DORMDURI_API_INTEGRATION_SHARD:\?/u,
  );
  const db = workflowJob(read('.github/workflows/ci.yml'), 'db');
  assertIncludesAll(db, ['fail-fast: false', 'POSTGRES_DB: dormduri']);
  assert.equal(occurrences(db, 'services:'), 1);
});

test('Web storybook shards own isolated runners and build the Storybook they check', () => {
  const [task] = fullRows['web-storybook-1-of-3'].tasks;
  assert.equal(task, 'web:ci:storybook:visual:shard');
  for (const shard of ['1/3', '2/3', '3/3']) {
    const row = fullRows[`web-storybook-${shard.replace('/', '-of-')}`];
    assert.equal(row.profile, 'browser');
    assert.deepEqual(row.tasks, [task]);
    assert.deepEqual(row.browsers, ['apps/web']);
    assert.deepEqual(row.prepare, ['pnpm shared:build']);
    // The environment of the Web unit row, without the Sentry artifact check's sentinel, and the shard.
    assert.deepEqual(row.env, {
      ...fullRows['web-unit'].env,
      DORMDURI_WEB_STORYBOOK_SHARD: shard,
    });
    // One Nx call that also runs the static build, the check's dependency.
    const calls = nxCalls(row.tasks, (name) => taskDependencies(graph, name));
    assert.deepEqual(
      calls.map(([stage]) => stage),
      ['ci:storybook:visual:shard'],
    );
    assert.ok(!calls[0].includes('--excludeTaskDependencies'));
  }
  assert.deepEqual(taskDependencies(graph, task), ['web:ci:storybook:build']);
  assert.ok(!fullRows.web.tasks.includes(task));
  assert.ok(fullRows.web.tasks.includes('web:ci:storybook:build'));
  // The shard runs the local command's check with its shard added.
  assert.equal(
    taskCommands[task].replace(/ --shard=\$\{DORMDURI_WEB_STORYBOOK_SHARD:\?[^}]+\}$/u, ''),
    scriptValue(webScripts, 'ci:storybook:visual'),
  );
  assert.ok(taskCommands[task] !== scriptValue(webScripts, 'ci:storybook:visual'));
});

test('Web browser shards own isolated runners and build the app they check', () => {
  const task = 'web:ci:e2e:shard';
  for (const shard of ['1/2', '2/2']) {
    const id = `web-browser-${shard.replace('/', '-of-')}`;
    const row = fullRows[id];
    assert.ok(row, `no row ${id}`);
    assert.equal(row.profile, 'browser');
    assert.deepEqual(row.tasks, [task]);
    assert.deepEqual(row.prepare, ['pnpm shared:build']);
    // The environment of the Web unit row, without the Sentry artifact check's sentinel, and the shard.
    assert.deepEqual(row.env, { ...fullRows['web-unit'].env, DORMDURI_WEB_BROWSER_SHARD: shard });
    // One Nx call that also runs the production build, the check's dependency.
    const calls = nxCalls(row.tasks, (name) => taskDependencies(graph, name));
    assert.deepEqual(
      calls.map(([stage]) => stage),
      ['ci:e2e:shard'],
    );
    assert.ok(!calls[0].includes('--excludeTaskDependencies'));
  }
  assert.ok(!fullRows.web.tasks.includes(task));
  // The shard runs the local command's check with its shard added.
  assert.equal(
    taskCommands[task].replace(/ --shard=\$\{DORMDURI_WEB_BROWSER_SHARD:\?[^}]+\}$/u, ''),
    scriptValue(webScripts, 'ci:e2e'),
  );
  assert.ok(taskCommands[task] !== scriptValue(webScripts, 'ci:e2e'));
});

test('the operations e2e row and the backoffice story row run one long check each', () => {
  for (const id of ['e2e-operations', 'backoffice-web-storybook'])
    assert.ok(fullRows[id], `no row ${id}`);
  const operations = fullRows['e2e-operations'];
  assert.deepEqual(operations.tasks, ['e2e:ci:test']);
  for (const key of ['profile', 'schema', 'prepare', 'browsers'])
    assert.deepEqual(operations[key], fullRows.e2e[key], key);
  const story = fullRows['backoffice-web-storybook'];
  assert.deepEqual(story.tasks, ['backoffice-web:ci:storybook:check']);
  assert.equal(story.profile, 'browser');
  assert.equal(story.schema, false);
  assert.deepEqual(story.prepare, ['pnpm shared:build']);
  assert.ok(!fullRows['backoffice-web'].tasks.includes('backoffice-web:ci:storybook:check'));
});

// A step condition that names a row which never runs in that job skips its step without a failure, so every row name in a
// profile job's conditions must be a row with a target of that profile (a pull request row runs in the job of the
// heaviest target it selects). A mention of the row id that this reader cannot read as such a name is reported too.
const ROW_NAME_FORMS = [
  [/matrix\.row\.id == '([\w-]+)'/gu, (id, name) => id === name],
  [/startsWith\(matrix\.row\.id, '([\w-]+)'\)/gu, (id, name) => id.startsWith(name)],
  [/"\$\{ROW_ID\}" = "([\w-]+)"/gu, (id, name) => id === name],
  [/"\$\{ROW_ID\}" == ([\w-]+)\*/gu, (id, name) => id.startsWith(name)],
];
function rowConditions(workflow, rowProfiles) {
  const problems = [];
  let names = 0;
  let job = null;
  for (const [index, line] of workflow.split('\n').entries()) {
    job = /^ {2}([a-z][\w-]*):$/u.exec(line)?.[1] ?? job;
    if (!PROFILES.includes(job) || /^\s*#/u.test(line)) continue;
    let rest = line.replaceAll('${{ matrix.row.id }}', '').replace(/^\s*ROW_ID:/u, '');
    for (const [form, matches] of ROW_NAME_FORMS)
      rest = rest.replace(form, (_, name) => {
        names += 1;
        const runs = [...rowProfiles].some(
          ([id, profiles]) => matches(id, name) && profiles.has(job),
        );
        if (!runs) problems.push(`${index + 1} ${job}: no row ${name} runs here`);
        return '';
      });
    if (/matrix\.row\.id|ROW_ID/u.test(rest))
      problems.push(`${index + 1} ${job}: condition not read: ${line.trim()}`);
  }
  return { names, problems };
}

test('every row name in a profile job condition is a row that runs in that job', () => {
  const rowProfiles = new Map();
  for (const task of ciTasks()) {
    const separator = task.indexOf(':');
    const { profile } = CI_TARGETS[task.slice(0, separator)][task.slice(separator + 1)];
    for (const id of rowsForTask(task))
      rowProfiles.set(id, (rowProfiles.get(id) ?? new Set()).add(profile));
  }
  const { names, problems } = rowConditions(read('.github/workflows/ci.yml'), rowProfiles);
  assert.ok(names > 0, 'the workflow has row conditions');
  assert.deepEqual(problems, []);
});

test('a condition on a row of another job, or one that cannot be read, is reported', () => {
  const rowProfiles = new Map([
    ['web', new Set(['static'])],
    ['web-browser-1-of-2', new Set(['browser'])],
  ]);
  const workflow = [
    'jobs:',
    '  browser:',
    "        if: ${{ matrix.row.id == 'web' }}",
    "        if: ${{ startsWith(matrix.row.id, 'web-browser-') }}",
    '          ROW_ID: ${{ matrix.row.id }}',
    '          name: ${{ matrix.row.id }}-report',
    '          if [ "${ROW_ID}" = "web" ]; then',
    '          if [[ "${ROW_ID}" == web-browser-* ]]; then',
    "        if: ${{ matrix.row.id != 'web' }}",
    '          case "${ROW_ID}" in',
    '  static:',
    "        if: ${{ matrix.row.id == 'web' }}",
    "        if: ${{ startsWith(matrix.row.id, 'web-browser-') }}",
  ].join('\n');
  assert.deepEqual(rowConditions(workflow, rowProfiles), {
    names: 6,
    problems: [
      '3 browser: no row web runs here',
      '7 browser: no row web runs here',
      "9 browser: condition not read: if: ${{ matrix.row.id != 'web' }}",
      '10 browser: condition not read: case "${ROW_ID}" in',
      '13 static: no row web-browser- runs here',
    ],
  });
});

test('profile jobs publish comparable stage timing and cache evidence', () => {
  const ci = read('.github/workflows/ci.yml');
  // The install stage is timed inside the workspace action with each row's label; run-ci-row times every other stage.
  assert.ok(
    read(SETUP_ACTION_PATH).includes(
      'run-timed-command.mjs --scope="$INSTALL_TIMING_SCOPE" --stage=install',
    ),
  );
  const runner = read('scripts/ci/lanes/run-ci-row.mjs');
  assertIncludesAll(runner, [
    "'scripts/ci/lanes/run-timed-command.mjs'",
    '`--scope=${row.label}`',
    '`--stage=${stage}`',
  ]);
  for (const profile of PROFILES) {
    const job = workflowJob(ci, profile);
    assertIncludesAll(job, [
      'install-timing-scope: ${{ matrix.row.label }}',
      'total_duration_seconds',
      'pnpm_store_cache_hit',
    ]);
  }
  for (const profile of ['static', 'browser'])
    assertIncludesAll(workflowJob(ci, profile), ['id: next-cache', 'next_build_cache_hit']);
});

test('compiler cache stays small, architecture-aware, and owner-local', () => {
  const ci = read('.github/workflows/ci.yml');
  assert.ok(!ci.includes('API TypeScript build info'));
  assert.ok(!ci.includes('apps/api/dist/.tsbuildinfo'));
  for (const profile of ['static', 'browser'])
    assertIncludesAll(workflowJob(ci, profile), [
      'path: apps/web/.next/cache',
      'Restore Web TypeScript build info',
      'apps/web/*.tsbuildinfo',
      '${{ runner.os }}-${{ runner.arch }}-web-tsc-',
    ]);
  // The rows that build Web restore its caches: the Web row in the static job, the browser shards in the browser job.
  for (const [profile, condition] of [
    ['static', "if: ${{ matrix.row.id == 'web' }}"],
    ['browser', "if: ${{ startsWith(matrix.row.id, 'web-browser-') }}"],
  ])
    assert.equal(occurrences(workflowJob(ci, profile), condition), 2, profile);
  // Pull request runs restore the build info; the dev cache-warm workflow saves it.
  assert.ok(!ci.includes('Save Web TypeScript build info'));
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
const ORCHESTRATION_JOBS = ['ci.yml plan', 'ci.yml lifecycle_gate', 'ci.yml ci-summary'];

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
// web-cd-contract.test.mjs, api-cd-contract.test.mjs and infra/backoffice-host/scripts/backoffice-cd-contract.test.mjs own
// which jobs of each CD workflow hold it. The deploy workflow only calls them: its calling jobs grant `id-token: write` to
// the called CD and it assumes no role itself (infra/release/scripts/deploy-workflow-contract.test.mjs).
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

test('the Web row reuses one production build and preserves bounded browser evidence', () => {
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
  // The browser smoke and the Sentry artifact check read the one build that Nx runs before them in their row.
  for (const target of ['ci:e2e:shard', 'ci:sentry:verify'])
    assert.deepEqual(graph.nodes.web.data.targets[target]?.dependsOn, ['ci:build'], target);
  const webCalls = nxCalls(fullRows.web.tasks, (task) => taskDependencies(graph, task));
  assert.equal(
    webCalls.filter(([stage]) => stage === 'ci:build').length,
    1,
    'one build per Web row',
  );
  assert.equal(
    taskCommands['web:ci:sentry:verify'],
    'node ../../infra/observability/scripts/sentry/check-build.mjs',
  );
  assert.equal(
    fullRows.web.env.SENTRY_AUTH_TOKEN,
    fullRows.web.env.SENTRY_ARTIFACT_SECRET_SENTINEL,
  );
  for (const target of ['ci:lint', 'ci:typecheck'])
    assert.equal(fullRows.web.targetEnv[target].NODE_OPTIONS, '--max-old-space-size=4096', target);
  assert.equal(
    fullRows.web.env.NODE_OPTIONS,
    undefined,
    'the heap stays off the unit tests and the build',
  );
  assert.match(playwrightConfig, /workers: process\.env\.CI \? 1 : undefined/);
  assertIncludesAll(playwrightConfig, ["name: 'desktop-chromium'", "name: 'mobile-chromium'"]);
  const ci = read('.github/workflows/ci.yml');
  assert.ok(!ci.includes('if: ${{ !cancelled() }}'));
  for (const profile of ['static', 'browser']) {
    const nextCache = stepBlock(workflowJob(ci, profile), 'path: apps/web/.next/cache');
    assert.match(nextCache, /runner\.os \}\}-\$\{\{ runner\.arch \}\}-next-/u);
    assert.ok(
      !nextCache.includes('apps/web/src'),
      `${profile}: the Next cache key leaves out sources`,
    );
  }
});

test('the Web unit row isolates unit work without the production build', () => {
  assert.deepEqual(fullRows['web-unit'].tasks, ['web:ci:test', 'web:ci:test:contracts']);
  assert.equal(fullRows['web-unit'].profile, 'static');
  assert.deepEqual(fullRows['web-unit'].browsers, []);
  for (const task of ['web:ci:test', 'web:ci:test:contracts'])
    assert.ok(!fullRows.web.tasks.includes(task), task);
  assert.ok(fullRows.web.tasks.includes('web:ci:build'));
  assert.ok(!fullRows['web-unit'].tasks.includes('web:ci:build'));
  for (const task of fullRows['web-unit'].tasks)
    assert.equal(
      graph.nodes.web.data.targets[task.slice('web:'.length)].dependsOn,
      undefined,
      task,
    );
});
