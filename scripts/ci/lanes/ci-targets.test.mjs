import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
import {
  CI_TARGET_NAMES,
  CI_TARGETS,
  PREPARE_COMMANDS,
  PROFILES,
  PROJECTS_WITHOUT_CI_TARGETS,
  ciTasks,
  isCiTask,
} from './ci-targets.mjs';
import { ciTaskCommands, commandTestFiles, testOwnership } from './test-ownership.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const graph = loadProjectGraph({ cwd: repoRoot });

// Until the agent workflow tests get their own Nx project, the Agent workflow gate of ci.yml runs them.
const TRANSITIONAL_TASKS = [
  {
    id: 'ci.yml Agent workflow gate',
    cwd: '.',
    command: 'node scripts/ci/lanes/run-repo-policy.mjs --suite agent-workflow',
  },
];

test('every Nx project has CI targets in the table or is a configuration package', () => {
  assert.deepEqual(
    Object.keys(graph.nodes).sort(),
    [...Object.keys(CI_TARGETS), ...PROJECTS_WITHOUT_CI_TARGETS].sort(),
  );
});

test('every CI target of the table is a target of its project', () => {
  const missing = ciTasks().filter((task) => {
    const [project, ...name] = task.split(':');
    return !graph.nodes[project]?.data?.targets?.[name.join(':')];
  });
  assert.deepEqual(missing, []);
  assert.ok(CI_TARGET_NAMES.includes('ci:test'));
  assert.equal(isCiTask('api', 'ci:test:unit'), true);
  // The API aggregate script and the API runtime contract subset stay local commands (S6PR-Q3).
  assert.equal(isCiTask('api', 'ci:test'), false);
  assert.equal(isCiTask('api', 'ci:test:runtime-config-health-contract'), false);
});

test('every CI target names a known profile and preparation', () => {
  for (const [project, targets] of Object.entries(CI_TARGETS))
    for (const [name, target] of Object.entries(targets)) {
      assert.ok(PROFILES.includes(target.profile), `${project}:${name} profile ${target.profile}`);
      if (target.prepare !== undefined)
        assert.ok(Object.hasOwn(PREPARE_COMMANDS, target.prepare), `${project}:${name} prepare`);
      if (target.install !== undefined) assert.equal(target.install, 'none', `${project}:${name}`);
    }
});

// Without an externalDependencies input Nx hashes every external package of the workspace into the target, so a lockfile
// change would select every CI target. Project inputs replace the nx.json targetDefaults, so the resolved inputs of each
// target must carry the entry.
test('every CI target declares its external dependencies', () => {
  const missing = ciTasks().filter((task) => {
    const [project, ...name] = task.split(':');
    const inputs = graph.nodes[project].data.targets[name.join(':')].inputs;
    return (
      !Array.isArray(inputs) ||
      !inputs.some(
        (input) => input && typeof input === 'object' && Array.isArray(input.externalDependencies),
      )
    );
  });
  assert.deepEqual(missing, []);
});

test('every tracked test file runs in exactly one CI target', () => {
  const { testFiles, unowned, duplicated, untracked, owners } = testOwnership(repoRoot, [
    ...ciTaskCommands(repoRoot, graph, CI_TARGETS),
    ...TRANSITIONAL_TASKS,
  ]);
  assert.ok(testFiles.length > 900, `the scan must see the tracked tests (${testFiles.length})`);
  assert.deepEqual(unowned, [], 'tests that no CI target runs');
  assert.deepEqual(duplicated, [], 'tests that more than one CI target runs');
  assert.deepEqual(untracked, [], 'files a CI target runs that are not tracked');
  // The infra and observability script tests run once, in their own projects' targets.
  const infra = [...owners].filter(([file]) => /^scripts\/(?:infra|observability)\//u.test(file));
  assert.equal(infra.length, 36);
  assert.deepEqual([...new Set(infra.flatMap(([, ids]) => ids))].sort(), [
    'infra-scripts:ci:test',
    'observability-scripts:ci:test',
  ]);
});

test('test commands resolve through pnpm scripts, sh -c, timed commands and the policy runners', () => {
  const context = { repoRoot };
  const infraStatic = commandTestFiles(context, '.', 'pnpm infra:check:static');
  assert.equal(infraStatic.length, 36);
  assert.deepEqual(
    commandTestFiles(context, '.', 'node scripts/infra/check/run.mjs --static-checks'),
    [],
  );
  const timed = commandTestFiles(
    context,
    '.',
    "node scripts/ci/lanes/run-timed-command.mjs --scope=Web --stage=unit -- sh -c 'pnpm --dir apps/web ci:test:contracts'",
  );
  assert.deepEqual(timed.sort(), [
    'apps/web/test/contracts/home-dashboard-e2e-fixture.test.mjs',
    'apps/web/test/contracts/web-vitest-project-ownership.test.mjs',
  ]);
  assert.deepEqual(commandTestFiles(context, 'apps/web', 'eslint && next build'), []);
  assert.throws(
    () => commandTestFiles(context, 'apps/web', 'npx vitest run'),
    /unsupported test command/u,
  );
});
