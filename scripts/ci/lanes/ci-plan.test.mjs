import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
// OSS-RL P7 ③a names are read from the namespace, so a module without them fails in each test with its RED name.
import * as ciPlanModule from './ci-plan.mjs';
import {
  NO_CHECK_PATHS,
  ROWS,
  parsePlanLogLine,
  planComparison,
  planGithubEvent,
  planLogLine,
  planMode,
  planRange,
  rowsByProfile,
  rowsForTask,
  rowsForTasks,
  selectTasks,
  uncoveredPaths,
} from './ci-plan.mjs';
import { changedPathsForComparison, resolveComparison } from './classify-changes.mjs';
import { CI_TARGETS, PROFILES, ciTasks } from './ci-targets.mjs';
import { affectedTasks, tasksByFile } from './task-affected.mjs';
import { ciTaskCommands } from './test-ownership.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const graph = loadProjectGraph({ cwd: repoRoot });
const projectRoots = Object.values(graph.nodes)
  .map((node) => node.data.root)
  .filter((root) => root && root !== '.');
const notIgnored = () => false;
const ids = (rows) => rows.map((row) => row.id);

test('every CI task runs in exactly one row, a sharded target in each of its shard rows', () => {
  // The cross-app e2e run is split by journey, not by shard; both rows run the same target.
  const shardRowIds = {
    'web:ci:storybook:visual:shard': [
      'web-storybook-1-of-3',
      'web-storybook-2-of-3',
      'web-storybook-3-of-3',
    ],
    'web:ci:e2e:shard': ['web-browser-1-of-2', 'web-browser-2-of-2'],
    'e2e:ci:test': ['e2e', 'e2e-operations'],
    'api:ci:test:integration:shard': [
      'api-integration-1-of-3',
      'api-integration-2-of-3',
      'api-integration-3-of-3',
    ],
  };
  for (const task of ciTasks()) {
    const rows = rowsForTask(task);
    if (Object.hasOwn(shardRowIds, task)) assert.deepEqual(rows, shardRowIds[task]);
    else assert.equal(rows.length, 1, `${task}: ${rows}`);
  }
  assert.equal(new Set(ROWS.map((row) => row.id)).size, ROWS.length);
});

test('a full run has every row in the job of its heaviest profile', () => {
  const rows = rowsForTasks(ciTasks());
  assert.deepEqual(Object.fromEntries(rows.map((row) => [row.id, row.profile])), {
    web: 'static',
    'web-storybook-1-of-3': 'browser',
    'web-storybook-2-of-3': 'browser',
    'web-storybook-3-of-3': 'browser',
    'web-browser-1-of-2': 'browser',
    'web-browser-2-of-2': 'browser',
    'web-unit': 'static',
    api: 'db',
    'api-integration-1-of-3': 'db',
    'api-integration-2-of-3': 'db',
    'api-integration-3-of-3': 'db',
    'backoffice-api': 'db',
    'backoffice-web': 'browser',
    'backoffice-web-storybook': 'browser',
    e2e: 'browser',
    'e2e-operations': 'browser',
    shared: 'db',
    'infra-tests': 'static',
    'infra-checks': 'container',
    'repo-policy': 'governance',
    'repo-tools': 'governance',
    'agent-workflow': 'governance',
  });
  const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
  assert.deepEqual(byId['api-integration-2-of-3'].env, {
    DORMDURI_API_INTEGRATION_DATABASE_ROLES: 'separated',
    DORMDURI_API_INTEGRATION_SHARD: '2/3',
  });
  assert.equal(byId.web.env.SENTRY_ARTIFACT_SECRET_SENTINEL, byId.web.env.SENTRY_AUTH_TOKEN);
  assert.deepEqual(byId.api.env, {});
  assert.deepEqual(byId['api-integration-2-of-3'].tasks, ['api:ci:test:integration:shard']);
  assert.equal(byId['agent-workflow'].install, 'none');
  assert.equal(byId['repo-policy'].install, 'workspace');
  assert.deepEqual(byId.e2e.browsers, ['e2e']);
  assert.deepEqual(byId['web-unit'].browsers, []);
  assert.equal(byId.web.schema, false);
  assert.equal(byId['backoffice-web'].schema, true);
  // The backoffice API preparation already builds the shared libraries, so the row runs it alone.
  assert.deepEqual(byId['backoffice-web'].prepare, ['pnpm backoffice-api:prepare']);
  assert.deepEqual(byId.web.prepare, ['pnpm shared:build']);
  for (const row of rows) {
    assert.equal(new Set(row.prepare).size, row.prepare.length, row.id);
    if (
      row.prepare.includes('pnpm api:prepare') ||
      row.prepare.includes('pnpm backoffice-api:prepare')
    )
      assert.equal(row.prepare.includes('pnpm shared:build'), false, row.id);
  }
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(rowsByProfile(rows)).map(([profile, list]) => [profile, list.length]),
    ),
    { governance: 3, static: 3, container: 1, db: 6, browser: 9 },
  );
});

// A sharded target's command reads its shard from the variable that `--shard=${NAME:?…}` names, and each of its rows sets
// that variable. The rows give every value from 1/N to N/N once, N being their number: a missing or repeated shard would
// leave tests out of a green run.
const shardVariable = (command) => /--shard=\$\{([A-Z_][A-Z0-9_]*):\?/u.exec(command)?.[1];
const shardCommands = ciTaskCommands(repoRoot, graph, CI_TARGETS).filter(({ command }) =>
  command.includes('--shard='),
);
const shardVariables = new Map(
  shardCommands.flatMap(({ id, command }) => {
    const variable = shardVariable(command);
    return variable ? [[id, variable]] : [];
  }),
);
function shardProblems(rows) {
  return [...shardVariables].flatMap(([task, variable]) => {
    const shards = rows.filter((row) => row.tasks.includes(task)).map((row) => row.env[variable]);
    const complete =
      shards.length > 0 &&
      shards.every((shard, index) => shard === `${index + 1}/${shards.length}`);
    return complete ? [] : [`${task}: ${shards.join(' ') || 'no row'}`];
  });
}

// A shard variable that this reader does not recognize would drop its target from the check below without a failure.
test('the shard check recognizes every command that takes a shard', () => {
  assert.equal(
    shardVariable('vitest run --shard=${DORMDURI_E2E_SHARD:?is required}'),
    'DORMDURI_E2E_SHARD',
  );
  assert.equal(
    shardVariable('vitest run --shard=${DORMDURI_SHARD:?is required}'),
    'DORMDURI_SHARD',
  );
  assert.equal(shardVariable('vitest run --shard=1/2'), undefined);
  assert.deepEqual(
    shardCommands.map(({ id }) => id).filter((id) => !shardVariables.has(id)),
    [],
    'commands with --shard= whose variable is not recognized',
  );
});

test('the rows of a sharded target run every shard exactly once', () => {
  assert.deepEqual(
    [...shardVariables.keys()].sort(),
    ['api:ci:test:integration:shard', 'web:ci:e2e:shard', 'web:ci:storybook:visual:shard'],
    'the targets whose command takes a shard',
  );
  const rows = rowsForTasks(ciTasks());
  assert.deepEqual(shardProblems(rows), []);
  // A row table without one shard row, and one whose row repeats another shard, are reported by target and shard values.
  const without = (id) => rows.filter((row) => row.id !== id);
  const repeated = (id, from) =>
    rows.map((row) =>
      row.id === id ? { ...row, env: rows.find((other) => other.id === from).env } : row,
    );
  assert.deepEqual(shardProblems(without('web-storybook-2-of-3')), [
    'web:ci:storybook:visual:shard: 1/3 3/3',
  ]);
  assert.deepEqual(shardProblems(without('api-integration-3-of-3')), [
    'api:ci:test:integration:shard: 1/3 2/3',
  ]);
  assert.deepEqual(shardProblems(without('web-browser-1-of-2')), ['web:ci:e2e:shard: 2/2']);
  assert.deepEqual(shardProblems(repeated('web-browser-2-of-2', 'web-browser-1-of-2')), [
    'web:ci:e2e:shard: 1/2 1/2',
  ]);
  assert.deepEqual(shardProblems(repeated('web-storybook-3-of-3', 'web-storybook-1-of-3')), [
    'web:ci:storybook:visual:shard: 1/3 2/3 1/3',
  ]);
  assert.deepEqual(shardProblems(repeated('api-integration-2-of-3', 'api-integration-1-of-3')), [
    'api:ci:test:integration:shard: 1/3 1/3 3/3',
  ]);
  assert.deepEqual(
    shardProblems(rows.filter((row) => !row.tasks.includes('web:ci:storybook:visual:shard'))),
    ['web:ci:storybook:visual:shard: no row'],
  );
});

// The cross-app e2e rows split the run by journey: each gives the e2e Playwright config one part of its projects
// (e2e/playwright.config.ts `E2E_PARTS`, which the config's metadata carries). A part without a row would leave its
// journeys out of a green run, and a part of two rows would run them twice.
const E2E_TASK = 'e2e:ci:test';
const E2E_PART_VARIABLE = 'DORMDURI_E2E_PART';
// Reads the config through Playwright. The file filter matches no test, so no test file is loaded: they import libraries
// that this checkout may not have built.
function loadE2eConfig(part) {
  const env = { ...process.env, CI: 'true', FORCE_COLOR: '0', NO_COLOR: '1' };
  delete env[E2E_PART_VARIABLE];
  if (part !== undefined) env[E2E_PART_VARIABLE] = part;
  const result = spawnSync(
    join(repoRoot, 'e2e/node_modules/.bin/playwright'),
    ['test', '--list', '--reporter=json', '--no-deps', '--pass-with-no-tests', 'no-test-file'],
    { cwd: join(repoRoot, 'e2e'), encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0)
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  const { config } = JSON.parse(result.stdout.slice(result.stdout.indexOf('{')));
  return { status: 0, config, projects: config.projects.map((project) => project.name) };
}
function partProblems(parts, rows) {
  const runs = rows
    .filter((row) => row.tasks.includes(E2E_TASK))
    .map((row) => row.env[E2E_PART_VARIABLE] ?? 'every part');
  return [...new Set([...parts, ...runs])].flatMap((part) => {
    const count = runs.filter((run) => run === part).length;
    if (!parts.includes(part)) return [`${part}: not a part of the config`];
    return count === 1 ? [] : [`${part}: ${count === 0 ? 'no row' : `${count} rows`}`];
  });
}

test('the cross-app e2e rows run every part of the Playwright config exactly once', () => {
  const all = loadE2eConfig();
  assert.equal(all.status, 0, all.output);
  const parts = all.config.metadata.e2eParts ?? {};
  const rows = rowsForTasks(ciTasks());
  assert.deepEqual(partProblems(Object.keys(parts), rows), []);
  assert.ok(Object.keys(parts).length > 1, 'the config has parts');
  // Each part runs its own projects, and together they are the projects of a run without the variable.
  for (const [part, projects] of Object.entries(parts))
    assert.deepEqual(loadE2eConfig(part).projects?.toSorted(), projects.toSorted(), part);
  assert.deepEqual(Object.values(parts).flat().toSorted(), all.projects.toSorted());
  // A row table without one part's row, and one whose rows run the same part, are reported by the part's name.
  assert.deepEqual(
    partProblems(
      Object.keys(parts),
      rows.filter((row) => row.id !== 'e2e-operations'),
    ),
    ['operations: no row'],
  );
  assert.deepEqual(
    partProblems(
      Object.keys(parts),
      rows.map((row) =>
        row.id === 'e2e-operations' ? { ...row, env: { [E2E_PART_VARIABLE]: 'member' } } : row,
      ),
    ),
    ['member: 2 rows', 'operations: no row'],
  );
});

test('the e2e Playwright config stops on a part it does not have', () => {
  for (const part of ['unknown', '', 'toString']) {
    const result = loadE2eConfig(part);
    assert.notEqual(result.status, 0, `part "${part}" must not load`);
    assert.ok(result.output.includes(`e2e parts: unknown part "${part}"`), result.output);
  }
});

test('a row runs only its selected targets and moves to the profile they need', () => {
  const [shared] = rowsForTasks(['@repo/shared:ci:test', '@repo/legal-util:ci:lint']);
  assert.equal(shared.id, 'shared');
  assert.equal(shared.profile, 'static');
  assert.equal(shared.schema, false);
  assert.deepEqual(shared.prepare, ['pnpm shared:build']);
  assert.deepEqual(
    shared.tasks,
    ['@repo/shared:ci:test', '@repo/legal-util:ci:lint'].sort(
      (a, b) => ciTasks().indexOf(a) - ciTasks().indexOf(b),
    ),
  );
  const [withDatabase] = rowsForTasks(['@repo/shared:ci:test', '@repo/database:ci:lint']);
  assert.equal(withDatabase.profile, 'db');
  assert.equal(withDatabase.schema, true);
  assert.deepEqual(withDatabase.prepare, [
    'pnpm --filter @repo/database prisma:generate',
    'pnpm shared:build',
  ]);
  assert.deepEqual(ids(rowsForTasks(['api:ci:test:integration:shard'])), [
    'api-integration-1-of-3',
    'api-integration-2-of-3',
    'api-integration-3-of-3',
  ]);
  assert.deepEqual(ids(rowsForTasks(['web:ci:test'])), ['web-unit']);
  assert.deepEqual(rowsForTasks([]), []);
});

// RED 3: a path that no CI target input covers and the no-check list does not name keeps every row, and so does a failed
// Nx run; a no-check path selects no row.
test('an uncovered path and a failed Nx run keep every row, a no-check path selects none', () => {
  const matched = new Map([
    ['apps/web/src/app/page.tsx', new Set(['web:ci:lint'])],
    ['.prettierrc', new Set(['ci-tooling:ci:format'])],
  ]);
  const ignored = (path) => path.endsWith('.env.example') || path.endsWith('.env.local');
  assert.deepEqual(
    uncoveredPaths({
      changedPaths: [
        'apps/web/src/app/page.tsx',
        'future-surface/unknown.file',
        '.prettierrc',
        'apps/web/.env.example',
        'apps/web/.env.local',
        'apps/web/src/new-file.ts',
      ],
      matched,
      projectRoots,
      ignored,
    }),
    ['future-surface/unknown.file', '.prettierrc', 'apps/web/.env.local'],
  );
  assert.ok(Object.hasOwn(NO_CHECK_PATHS, 'apps/web/.env.example'));

  const failing = planComparison({
    comparison: { base: 'a', head: 'b' },
    changedPaths: ['docs/README.md'],
    graph,
    ignored: notIgnored,
    affected: () => {
      throw new Error('nx exploded');
    },
    projectsAffected: () => [],
  });
  assert.match(failing.failOpen, /^nx-failed: nx exploded/u);
  assert.equal(failing.rows.length, ROWS.length);

  const unknown = planComparison({
    comparison: { base: 'a', head: 'b' },
    changedPaths: ['future-surface/unknown.file'],
    graph,
    ignored: notIgnored,
    affected: () => ({}),
    projectsAffected: () => [],
  });
  assert.equal(unknown.failOpen, 'uncovered-paths');
  assert.deepEqual(unknown.uncovered, ['future-surface/unknown.file']);
  assert.equal(unknown.rows.length, ROWS.length);

  const noCheck = planComparison({
    comparison: { base: 'a', head: 'b' },
    changedPaths: ['apps/web/.env.example'],
    graph,
    ignored: (path) => path === 'apps/web/.env.example',
    affected: () => ({}),
    projectsAffected: () => [],
  });
  assert.equal(noCheck.failOpen, null);
  assert.deepEqual(noCheck.rows, []);
});

test('every no-check path is tracked and selects no CI target', () => {
  const matched = tasksByFile(affectedTasks({ files: Object.keys(NO_CHECK_PATHS), cwd: repoRoot }));
  for (const path of Object.keys(NO_CHECK_PATHS)) {
    assert.ok(readFileSync(new URL(`../../../${path}`, import.meta.url)), path);
    assert.equal(matched.has(path), false, path);
  }
});

test('a lockfile change adds every CI target of the type:e2e projects that project-level affected marks', () => {
  const affected = { 'web:ci:lint': [] };
  assert.deepEqual(
    [
      ...selectTasks({
        affected,
        changedPaths: ['pnpm-lock.yaml'],
        lockfileProjects: ['web', 'e2e'],
        graph,
      }),
    ].sort(),
    ['e2e:ci:graph-boundary', 'e2e:ci:lint', 'e2e:ci:test', 'e2e:ci:typecheck', 'web:ci:lint'],
  );
  assert.deepEqual(
    [
      ...selectTasks({
        affected,
        changedPaths: ['apps/web/package.json'],
        lockfileProjects: ['e2e'],
        graph,
      }),
    ],
    ['web:ci:lint'],
  );
});

test('a dev push runs every row; pull requests and main pushes run the pull request plan', () => {
  assert.equal(planMode({ eventName: 'push', ref: 'refs/heads/dev' }), 'full');
  assert.equal(planMode({ eventName: 'push', ref: 'refs/heads/main' }), 'pr');
  assert.equal(planMode({ eventName: 'pull_request', ref: 'refs/pull/1/merge' }), 'pr');
  const full = planComparison({ comparison: null, changedPaths: [], mode: 'full', graph });
  assert.equal(full.rows.length, ROWS.length);
  assert.equal(full.failOpen, null);
});

test('the plan log line round-trips through an Actions log timestamp', () => {
  const plan = { mode: 'pr', failOpen: null, rows: rowsForTasks(['web:ci:test', 'api:ci:lint']) };
  const line = `2026-12-04T01:02:03.4567890Z ${planLogLine(plan)}`;
  assert.deepEqual(parsePlanLogLine(`noise\n${line}\nmore`), {
    mode: 'pr',
    failOpen: null,
    rows: ['web-unit', 'api'],
  });
  assert.equal(parsePlanLogLine('no plan here'), undefined);
});

// The path samples of the classifier's change-impact fixture, now with the rows the plan picks. A case's rows are the rows
// of the CI tasks its paths select (task-level affected is a union over paths), or every row when a path is uncovered.
const CASES = JSON.parse(
  readFileSync(new URL('./fixtures/change-impact-cases.json', import.meta.url), 'utf8'),
);
test('the change impact cases select their expected rows', () => {
  const paths = [...new Set(CASES.flatMap((entry) => entry.paths))];
  const exists = (path) => {
    try {
      readFileSync(new URL(`../../../${path}`, import.meta.url));
      return true;
    } catch {
      return false;
    }
  };
  const matched = tasksByFile(affectedTasks({ files: paths.filter(exists), cwd: repoRoot }));
  for (const entry of CASES) {
    // Nx reads the inputs of files that exist; only a case that keeps every row may name a path outside the tree.
    if (entry.rows !== 'every')
      for (const path of entry.paths) assert.ok(exists(path), `${entry.name}: ${path} must exist`);
    const uncovered = uncoveredPaths({
      changedPaths: entry.paths,
      matched,
      projectRoots,
      ignored: notIgnored,
    });
    const rows = uncovered.length
      ? 'every'
      : ids(rowsForTasks(entry.paths.flatMap((path) => [...(matched.get(path) ?? [])])));
    assert.deepEqual(rows, entry.rows, entry.name);
  }
});

// A pull request event names the base branch tip, which can be ahead of the pull request's fork point. The plan compares
// from the merge-base as Nx affected does, so a path that only the base branch changed is not a change of the pull
// request (it would be uncovered and keep every row); the shared comparison keeps the event base.
test('a pull request behind its base plans from the merge-base', () => {
  const repository = temporaryRepository();
  try {
    repository.write('docs/README.md', '# Docs\n');
    repository.write('apps/web/src/page.ts', 'export const page = 1;\n');
    const fork = repository.commit('fork point');
    repository.git('checkout', '-q', '-b', 'feature');
    repository.write('apps/web/src/page.ts', 'export const page = 2;\n');
    const head = repository.commit('pull request change');
    repository.git('checkout', '-q', '-b', 'base', fork);
    repository.write('docs/README.md', '# Docs\n\nBase moved.\n');
    const baseTip = repository.commit('base moves');
    const event = { pull_request: { base: { sha: baseTip }, head: { sha: head } } };
    const comparison = resolveComparison({
      eventName: 'pull_request',
      event,
      cwd: repository.root,
    });
    assert.deepEqual(comparison, { base: baseTip, head, strategy: 'event-sha' });
    const range = planRange(comparison, repository.root);
    assert.deepEqual(range, { base: fork, head, strategy: 'event-sha' });
    assert.deepEqual(changedPathsForComparison(range, repository.root), ['apps/web/src/page.ts']);
    const push = { base: fork, head, strategy: 'merge-base' };
    assert.deepEqual(planRange(push, repository.root), push);
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

function temporaryRepository() {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-ci-plan-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q');
  git('config', 'user.email', 'ci@example.invalid');
  git('config', 'user.name', 'CI');
  git('config', 'commit.gpgsign', 'false');
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { root, git, write, commit };
}

// An explain stand-in: every given path matches the format and repository policy targets.
const policyExplain = (paths) => () =>
  Object.fromEntries(
    ['ci-tooling:ci:format', 'ci-tooling:ci:test'].map((task) => [
      task,
      paths.map((file) => ({ kind: 'input-file', file, pattern: 'docs/**/*' })),
    ]),
  );

test('the plan step outputs the rows by profile, the formatting scope and the changed paths it covers', () => {
  const repository = temporaryRepository();
  const event = join(repository.root, '..', `${basename(repository.root)}-event.json`);
  try {
    repository.write('docs/a.md', '# A\n');
    repository.write('docs/b.md', '# B\n');
    const base = repository.commit('base');
    rmSync(join(repository.root, 'docs/b.md'));
    repository.write('docs/a.md', '# A\n\nEdited.\n');
    const head = repository.commit('docs');
    repository.write('.prettierrc', '{}\n');
    const configHead = repository.commit('config');
    const run = (before, after, ref = 'refs/heads/main', paths = ['docs/a.md', 'docs/b.md']) => {
      writeFileSync(event, JSON.stringify({ before, after }));
      return planGithubEvent({
        eventName: 'push',
        eventPath: event,
        githubSha: after,
        ref,
        cwd: repository.root,
        graph,
        ignored: notIgnored,
        affected: policyExplain(paths),
        projectsAffected: () => [],
      }).outputs;
    };

    const changed = run(base, head);
    assert.equal(changed.mode, 'pr');
    assert.equal(changed.fail_open, '');
    assert.equal(changed.formatting_scope, 'changed');
    assert.deepEqual(JSON.parse(changed.formatting_paths_json).toSorted(), [
      'docs/a.md',
      'docs/b.md',
    ]);
    assert.deepEqual(
      JSON.parse(changed.governance_rows).map((row) => row.id),
      ['repo-policy'],
    );
    assert.equal(changed.governance_count, '1');
    assert.equal(changed.browser_count, '0');
    assert.deepEqual(JSON.parse(changed.browser_rows), []);

    const config = run(head, configHead, 'refs/heads/main', ['.prettierrc']);
    assert.equal(config.formatting_scope, 'full');
    assert.equal(config.formatting_paths_json, '[]');

    // A dev push runs every row, checks the whole tree's formatting and keeps the pull request rows of its range.
    const full = run(base, head, 'refs/heads/dev');
    assert.equal(full.mode, 'full');
    assert.equal(full.formatting_scope, 'full');
    assert.deepEqual(JSON.parse(full.pull_request_rows_json), ['repo-policy']);
    assert.equal(
      PROFILES.reduce((sum, profile) => sum + Number(full[`${profile}_count`]), 0),
      ROWS.length,
    );

    // A path that no CI target input covers keeps every row and the full formatting check.
    const unknown = run(base, head, 'refs/heads/main', ['docs/a.md']);
    assert.equal(unknown.fail_open, 'uncovered-paths');
    assert.deepEqual(JSON.parse(unknown.uncovered_paths_json), ['docs/b.md']);
    assert.equal(unknown.formatting_scope, 'full');
  } finally {
    rmSync(event, { force: true });
    rmSync(repository.root, { recursive: true, force: true });
  }
});

test('a fallback comparison against the head parent keeps the full formatting check', () => {
  const repository = temporaryRepository();
  try {
    repository.write('docs/a.md', '# A\n');
    repository.commit('base');
    repository.write('docs/a.md', '# A\n\nEdited.\n');
    const head = repository.commit('docs');
    const result = planGithubEvent({
      eventName: 'workflow_dispatch',
      githubSha: head,
      ref: 'refs/heads/feature',
      cwd: repository.root,
      graph,
      ignored: notIgnored,
      affected: policyExplain(['docs/a.md']),
      projectsAffected: () => [],
    });
    assert.equal(result.comparison.strategy, 'head-parent');
    assert.deepEqual(result.changedPaths, ['docs/a.md']);
    assert.equal(result.outputs.formatting_scope, 'full');
    assert.equal(result.outputs.formatting_paths_json, '[]');
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

test('a comparison or Nx failure keeps every row and the full formatting check', () => {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-ci-plan-failure-'));
  try {
    writeFileSync(join(root, 'event.json'), '{not json');
    const broken = planGithubEvent({
      eventName: 'pull_request',
      eventPath: join(root, 'event.json'),
      ref: 'refs/pull/1/merge',
      cwd: root,
      graph,
      ignored: notIgnored,
    });
    assert.match(broken.outputs.fail_open, /^comparison-failed: /u);
    assert.doesNotMatch(broken.outputs.fail_open, /\n/u);
    assert.equal(broken.plan.rows.length, ROWS.length);
    assert.equal(broken.outputs.formatting_scope, 'full');
    assert.equal(broken.outputs.formatting_paths_json, '[]');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const repository = temporaryRepository();
  try {
    repository.write('docs/a.md', '# A\n');
    const base = repository.commit('base');
    repository.write('docs/a.md', '# A\n\nEdited.\n');
    const head = repository.commit('docs');
    const event = join(repository.root, 'event.json');
    writeFileSync(event, JSON.stringify({ before: base, after: head }));
    const failed = planGithubEvent({
      eventName: 'push',
      eventPath: event,
      githubSha: head,
      ref: 'refs/heads/main',
      cwd: repository.root,
      graph,
      ignored: notIgnored,
      affected: () => {
        throw new Error('nx exploded');
      },
      projectsAffected: () => [],
    });
    assert.equal(failed.outputs.fail_open, 'nx-failed: nx exploded');
    assert.equal(failed.plan.rows.length, ROWS.length);
    assert.equal(failed.outputs.formatting_scope, 'full');
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

test('an empty comparison runs the repository policy and agent workflow rows', () => {
  const plan = planComparison({
    comparison: { base: 'a', head: 'a' },
    changedPaths: [],
    graph,
    ignored: notIgnored,
    affected: () => {
      throw new Error('an empty comparison needs no Nx run');
    },
  });
  assert.equal(plan.failOpen, null);
  assert.deepEqual(ids(plan.rows), ['repo-policy', 'agent-workflow']);
  assert.ok(plan.rows[0].tasks.includes('ci-tooling:ci:format'));
});

// The Web Storybook visual check runs after its static build (an Nx dependency) and after the browser job installs the
// Chromium headless shell; a row runs its preparation before its targets.
test('the browser job installs Chromium before a row runs its targets, the visual check after its build', () => {
  const visual = graph.nodes.web.data.targets['ci:storybook:visual:shard'];
  assert.deepEqual(visual.dependsOn, ['ci:storybook:build']);
  const workflow = readFileSync(
    new URL('../../../.github/workflows/ci.yml', import.meta.url),
    'utf8',
  );
  const browser = workflow.slice(
    workflow.indexOf('\n  browser:'),
    workflow.indexOf('\n  container:'),
  );
  const step = (name) => browser.indexOf(`- name: ${name}`);
  assert.ok(step('Prepare row') > 0);
  assert.ok(step('Install Playwright Chromium') > step('Prepare row'));
  assert.ok(step('Run row targets') > step('Install Playwright Chromium'));
});

// OSS-RL P7 ③a (plan 3.8 ③a contract goal 3): the agent workflow row checks out one commit, so the plan hands it the
// mode, the comparison and the changed paths with their status (KNU_AGENT_CI); a full run's row installs, because it
// runs every policy test under the read trace for the commit's index.
const agentExplain = (paths) => () =>
  Object.fromEntries(
    ['agent-workflow:ci:test'].map((task) => [
      task,
      paths.map((file) => ({ kind: 'input-file', file, pattern: 'docs/**/*' })),
    ]),
  );

test('the agent workflow row gets the comparison and installs only in a full run (P7③a RED R5)', () => {
  const { agentRowContext, withAgentContext, AGENT_CHANGES_BYTES } = ciPlanModule;
  assert.equal(
    typeof withAgentContext,
    'function',
    'P7③a R5: ci-plan.mjs withAgentContext is not there',
  );
  const comparison = { base: 'a'.repeat(40), head: 'b'.repeat(40), strategy: 'merge-base' };
  const changes = [{ status: 'M', path: 'docs/x.md' }];
  const rows = [
    {
      id: 'agent-workflow',
      install: 'none',
      env: { KEEP: '1' },
      tasks: ['agent-workflow:ci:test'],
    },
    { id: 'repo-policy', install: 'workspace', tasks: ['ci-tooling:ci:test'] },
  ];
  const pr = withAgentContext(
    rows,
    agentRowContext({ mode: 'pr', comparison, precise: true, changes }),
  );
  assert.equal(pr[0].install, 'none');
  assert.equal(pr[0].env.KEEP, '1');
  assert.deepEqual(JSON.parse(pr[0].env.KNU_AGENT_CI), {
    schema: 'knu-agent-ci/v1',
    mode: 'pr',
    ...comparison,
    changes,
  });
  assert.deepEqual(pr[1], rows[1]);
  const full = withAgentContext(
    rows,
    agentRowContext({ mode: 'full', comparison, precise: true, changes }),
  );
  assert.equal(full[0].install, 'workspace');
  assert.equal(JSON.parse(full[0].env.KNU_AGENT_CI).mode, 'full');
  // An imprecise comparison or changes past the environment budget give no changes: the row runs the whole suite.
  assert.equal(agentRowContext({ mode: 'pr', comparison, precise: false, changes }).changes, null);
  const many = Array.from({ length: 1500 }, (_, index) => ({
    status: 'M',
    path: `docs/many/${'x'.repeat(16)}-${index}.md`,
  }));
  assert.ok(Buffer.byteLength(JSON.stringify(many)) > AGENT_CHANGES_BYTES);
  assert.equal(
    agentRowContext({ mode: 'pr', comparison, precise: true, changes: many }).changes,
    null,
  );
  // The limit is inclusive (P7③a operator sweep): a list of exactly AGENT_CHANGES_BYTES is handed over, one byte more is
  // not.
  const sized = (bytes) => {
    const frame = Buffer.byteLength(JSON.stringify([{ status: 'M', path: '' }]));
    return [{ status: 'M', path: 'x'.repeat(bytes - frame) }];
  };
  const exact = sized(AGENT_CHANGES_BYTES);
  assert.equal(Buffer.byteLength(JSON.stringify(exact)), AGENT_CHANGES_BYTES);
  assert.deepEqual(
    agentRowContext({ mode: 'pr', comparison, precise: true, changes: exact }).changes,
    exact,
  );
  assert.equal(
    agentRowContext({
      mode: 'pr',
      comparison,
      precise: true,
      changes: sized(AGENT_CHANGES_BYTES + 1),
    }).changes,
    null,
  );
});

test('the plan step hands the agent workflow row the merge-base comparison and the name status of its changes (P7③a RED R5)', () => {
  assert.equal(
    typeof ciPlanModule.changesForComparison,
    'function',
    'P7③a R5: ci-plan.mjs changesForComparison is not there',
  );
  const repository = temporaryRepository();
  const event = join(repository.root, '..', `${basename(repository.root)}-event.json`);
  try {
    repository.write('docs/a.md', '# A\n');
    repository.write('docs/b.md', '# B\n');
    const base = repository.commit('base');
    repository.git('mv', 'docs/a.md', 'docs/c.md');
    repository.write('docs/b.md', '# B\n\nEdited.\n');
    const head = repository.commit('docs');
    const paths = ['docs/a.md', 'docs/b.md', 'docs/c.md'];
    const run = (ref) => {
      writeFileSync(event, JSON.stringify({ before: base, after: head }));
      return planGithubEvent({
        eventName: 'push',
        eventPath: event,
        githubSha: head,
        ref,
        cwd: repository.root,
        graph,
        ignored: notIgnored,
        affected: agentExplain(paths),
        projectsAffected: () => [],
      }).outputs;
    };
    const agentRow = (outputs) =>
      JSON.parse(outputs.governance_rows).find((row) => row.id === 'agent-workflow');
    const changes = [
      { status: 'D', path: 'docs/a.md' },
      { status: 'M', path: 'docs/b.md' },
      { status: 'A', path: 'docs/c.md' },
    ];
    const pr = agentRow(run('refs/heads/main'));
    assert.ok(pr, 'the pull request plan picks the agent workflow row');
    assert.equal(pr.install, 'none');
    assert.deepEqual(JSON.parse(pr.env.KNU_AGENT_CI), {
      schema: 'knu-agent-ci/v1',
      mode: 'pr',
      base,
      head,
      strategy: 'event-sha',
      changes,
    });
    const full = agentRow(run('refs/heads/dev'));
    assert.equal(full.install, 'workspace');
    assert.deepEqual(JSON.parse(full.env.KNU_AGENT_CI), {
      schema: 'knu-agent-ci/v1',
      mode: 'full',
      base,
      head,
      strategy: 'event-sha',
      changes,
    });
  } finally {
    rmSync(event, { force: true });
    rmSync(repository.root, { recursive: true, force: true });
  }
});
