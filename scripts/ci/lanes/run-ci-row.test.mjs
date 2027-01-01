import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { rowsForTasks } from './ci-plan.mjs';
import { ciTasks } from './ci-targets.mjs';
import { loadProjectGraph } from './affected-projects.mjs';
import {
  SCHEMA_COMMAND,
  nxCalls,
  projectJsonCommand,
  rowSteps,
  stepEnvironment,
  taskDependencies,
} from './run-ci-row.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const byId = Object.fromEntries(rowsForTasks(ciTasks()).map((row) => [row.id, row]));

const call = (task, excluded = false) => {
  const [project, ...target] = task.split(':');
  return [
    target.join(':'),
    'node_modules/.bin/nx',
    'run-many',
    `--targets=${target.join(':')}`,
    `--projects=${project}`,
    '--skip-nx-cache',
    '--outputStyle=static',
    ...(excluded ? ['--excludeTaskDependencies'] : []),
  ];
};

test('a row runs each task once as its own timed Nx call, its dependencies first and without the cache', () => {
  const dependencies = {
    'web:ci:e2e:shard': ['web:ci:build'],
    'web:ci:sentry:verify': ['web:ci:build'],
    'e2e:ci:test': ['backoffice-api:ci:build', 'backoffice-web:ci:build'],
    'web:ci:typecheck': [null],
  };
  const dependenciesOf = (task) => dependencies[task] ?? [];
  // The browser smoke and the Sentry check reuse the build that ran before them in the row.
  assert.deepEqual(
    nxCalls(['web:ci:e2e:shard', 'web:ci:build', 'web:ci:sentry:verify'], dependenciesOf),
    [call('web:ci:build'), call('web:ci:e2e:shard', true), call('web:ci:sentry:verify', true)],
  );
  // A dependency outside the row runs first as its own call, staged by task name, when another dependency of the task
  // ran in the row, so the row's build runs once (the backoffice Web e2e also starts the backoffice API build).
  const backoffice = (task) =>
    task === 'backoffice-web:ci:e2e' ? ['backoffice-web:ci:build', 'backoffice-api:ci:build'] : [];
  const apiBuild = call('backoffice-api:ci:build');
  apiBuild[0] = 'backoffice-api:ci:build';
  assert.deepEqual(nxCalls(['backoffice-web:ci:e2e', 'backoffice-web:ci:build'], backoffice), [
    call('backoffice-web:ci:build'),
    apiBuild,
    call('backoffice-web:ci:e2e', true),
  ]);
  // When no dependency ran in the row, or one this reader cannot name, the dependencies run with their task.
  assert.deepEqual(
    nxCalls(['web:ci:e2e:shard', 'e2e:ci:test', 'web:ci:typecheck'], dependenciesOf),
    [call('web:ci:e2e:shard'), call('e2e:ci:test'), call('web:ci:typecheck')],
  );
  assert.throws(
    () => nxCalls(['a:x', 'a:y'], (task) => (task === 'a:x' ? ['a:y'] : ['a:x'])),
    /task dependency cycle/u,
  );
  const graph = loadProjectGraph({ cwd: repoRoot });
  assert.deepEqual(taskDependencies(graph, 'web:ci:e2e:shard'), ['web:ci:build']);
  assert.deepEqual(taskDependencies(graph, 'e2e:ci:test'), [
    'backoffice-api:ci:build',
    'backoffice-web:ci:build',
  ]);
  assert.deepEqual(taskDependencies(graph, 'web:ci:lint'), []);
  const web = nxCalls(byId.web.tasks, (task) => taskDependencies(graph, task));
  assert.equal(web.filter(([stage]) => stage === 'ci:build').length, 1);
  assert.deepEqual(
    web
      .filter((step) => step.includes('--excludeTaskDependencies'))
      .map(([stage]) => stage)
      .sort(),
    ['ci:sentry:verify'],
  );
  // A browser shard's build is outside its row, so its one call runs the build with it.
  assert.deepEqual(
    nxCalls(byId['web-browser-1-of-2'].tasks, (task) => taskDependencies(graph, task)),
    [call('web:ci:e2e:shard')],
  );
  // The story check's build is in the Web row, not in the shard rows, so each shard's call runs the build with it.
  assert.deepEqual(
    nxCalls(byId['web-storybook-1-of-3'].tasks, (task) => taskDependencies(graph, task)),
    [call('web:ci:storybook:visual:shard')],
  );
  const backofficeWeb = nxCalls(byId['backoffice-web'].tasks, (task) =>
    taskDependencies(graph, task),
  );
  assert.equal(backofficeWeb.filter(([stage]) => stage === 'ci:build').length, 1);
  assert.ok(backofficeWeb.some(([stage]) => stage === 'backoffice-api:ci:build'));
  assert.ok(
    backofficeWeb.find(([stage]) => stage === 'ci:e2e').includes('--excludeTaskDependencies'),
  );
});

test('a row migrates the CI schema only when a target needs it and then runs its preparation once', () => {
  assert.deepEqual(rowSteps(byId['backoffice-web'], 'prepare'), [
    ['schema', ...SCHEMA_COMMAND],
    ['prepare', 'sh', '-c', 'pnpm backoffice-api:prepare'],
  ]);
  assert.deepEqual(rowSteps(byId['repo-policy'], 'prepare'), []);
  assert.deepEqual(rowSteps(byId.e2e, 'browsers'), [
    [
      'browser-install',
      'pnpm',
      '--dir',
      'e2e',
      'exec',
      'playwright',
      'install',
      '--with-deps',
      '--only-shell',
      'chromium',
    ],
  ]);
  assert.deepEqual(rowSteps(byId['web-unit'], 'browsers'), []);
  assert.throws(() => rowSteps(byId.web, 'deploy'), /unknown phase deploy/u);
});

// The agent workflow row installs no package, so it cannot run Nx: it runs its target's command from the project file.
test('a row without an install runs its target commands directly', () => {
  const steps = rowSteps(byId['agent-workflow'], 'targets', {
    projectCommand: (task) => projectJsonCommand(repoRoot, task),
  });
  assert.equal(steps.length, 1);
  const [stage, shell, flag, command] = steps[0];
  assert.deepEqual([stage, shell, flag], ['ci:test', 'sh', '-c']);
  assert.match(command, /^cd "\.?" && node /u);
  assert.throws(
    () => projectJsonCommand(repoRoot, 'agent-workflow:ci:lint'),
    /not an nx:run-commands target/u,
  );
  assert.deepEqual(
    rowSteps(byId.api, 'targets').map(([stage]) => stage),
    byId.api.tasks.map((task) => task.slice('api:'.length)),
  );
});

// The Web static checks run with the larger heap; the unit tests, the build and the browser checks do not
// (docs/development/troubleshooting/ci/web-eslint-node-heap-oom.md), and neither do the steps before the targets.
test('a target-scoped environment reaches only that target and the static checks run without dependencies', () => {
  const graph = loadProjectGraph({ cwd: repoRoot });
  const heap = (row, phase, stage) => stepEnvironment(row, phase, stage, {}).NODE_OPTIONS;
  const staticTargets = ['ci:lint', 'ci:typecheck'];
  assert.deepEqual(Object.keys(byId.web.targetEnv).sort(), staticTargets);
  for (const task of byId.web.tasks) {
    const target = task.slice(task.indexOf(':') + 1);
    assert.equal(
      heap(byId.web, 'targets', target),
      staticTargets.includes(target) ? '--max-old-space-size=4096' : undefined,
      target,
    );
  }
  for (const target of staticTargets)
    assert.deepEqual(taskDependencies(graph, `web:${target}`), [], target);
  for (const task of byId['web-unit'].tasks)
    assert.equal(heap(byId['web-unit'], 'targets', task.slice(task.indexOf(':') + 1)), undefined);
  assert.equal(heap(byId.web, 'prepare', 'ci:lint'), undefined);
  assert.equal(byId['web-unit'].env.SENTRY_AUTH_TOKEN, undefined);
  assert.equal(
    stepEnvironment(byId.web, 'targets', 'ci:build', {}).SENTRY_AUTH_TOKEN,
    'sentry-ci-secret-must-not-ship',
  );
});

// Nx forks each task with FORCE_COLOR=true unless the environment sets it, which colors the values a task's child processes
// print (an API unit test compares a child's output). The Nx calls of the targets phase run with FORCE_COLOR=0; a row that
// installs nothing runs its commands without Nx, and the preparation steps run before any Nx task.
test('the Nx calls of the targets phase run without the forced task colors', () => {
  const color = (row, phase, stage) => stepEnvironment(row, phase, stage, {}).FORCE_COLOR;
  const nxRows = Object.values(byId).filter((row) => row.install !== 'none');
  assert.ok(nxRows.length > 0);
  for (const row of nxRows)
    for (const task of row.tasks) {
      const target = task.slice(task.indexOf(':') + 1);
      assert.equal(color(row, 'targets', target), '0', `${row.id} ${target}`);
      assert.equal(color(row, 'prepare', target), undefined, `${row.id} ${target} prepare`);
    }
  const direct = Object.values(byId).filter((row) => row.install === 'none');
  assert.ok(direct.length > 0);
  for (const row of direct)
    for (const task of row.tasks)
      assert.equal(color(row, 'targets', task.slice(task.indexOf(':') + 1)), undefined, row.id);
});
