import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { loadProjectGraph, NX_ENV } from './affected-projects.mjs';

// Runs one row of the CI plan (scripts/ci/lanes/ci-plan.mjs) in its profile job: `prepare` migrates the CI database
// schema when a target needs it and runs the row's preparation once, `browsers` installs the Chromium headless shell the
// Playwright projects run, and `targets` runs each of the row's CI targets as an Nx task without the Nx cache (OQ-RS1
// closed). A row whose targets need no installed package runs their commands directly. Every step is timed
// (run-timed-command.mjs) under the row label, a target under its own name, with the row environment and, for a target,
// the row's `targetEnv` of that target. Usage: node scripts/ci/lanes/run-ci-row.mjs <prepare|browsers|targets>,
// with the row JSON in CI_ROW.

export const SCHEMA_COMMAND = [
  'pnpm',
  '--dir',
  'packages/database',
  'exec',
  'prisma',
  'migrate',
  'deploy',
  '--schema',
  'prisma/schema.prisma',
];

const splitTask = (task) => {
  const separator = task.indexOf(':');
  return { project: task.slice(0, separator), target: task.slice(separator + 1) };
};

// The tasks a task depends on (its target's `dependsOn` in the Nx project graph); `null` stands for a dependency this
// reader does not resolve to tasks (`^target`, `dependencies: true`), which never counts as already run.
export function taskDependencies(graph, task) {
  const { project, target } = splitTask(task);
  return (graph.nodes[project]?.data?.targets?.[target]?.dependsOn ?? []).flatMap((entry) => {
    if (typeof entry === 'string') return entry.startsWith('^') ? [null] : [`${project}:${entry}`];
    if (Array.isArray(entry.projects))
      return entry.projects.map((name) => `${name}:${entry.target}`);
    return [null];
  });
}

// One Nx call per task, so each target is its own timed stage. Tasks run in the row's order with their dependencies
// first; a task whose dependencies all ran earlier in the row skips them (`--excludeTaskDependencies`), so a build that
// the browser checks reuse runs once. When only some of a task's dependencies ran (the backoffice Web e2e needs its own
// build, run in the row, and the backoffice API build, outside it), the others run first as their own calls, staged by
// task name, and the task then skips them all. When none ran (the backoffice builds of the cross-app e2e run) or a
// dependency cannot be named, they run with the task. Nx cache is off (OQ-RS1 closed).
export function nxCalls(tasks, dependenciesOf = () => []) {
  const ran = new Set();
  const ordered = [];
  const visit = (task, path = []) => {
    if (ordered.includes(task) || !tasks.includes(task)) return;
    if (path.includes(task))
      throw new Error(`task dependency cycle: ${[...path, task].join(' > ')}`);
    for (const dependency of dependenciesOf(task))
      if (dependency) visit(dependency, [...path, task]);
    ordered.push(task);
  };
  for (const task of tasks) visit(task);
  const call = (task, stage, excluded) => {
    const { project, target } = splitTask(task);
    return [
      stage,
      'node_modules/.bin/nx',
      'run-many',
      `--targets=${target}`,
      `--projects=${project}`,
      '--skip-nx-cache',
      '--outputStyle=static',
      ...(excluded ? ['--excludeTaskDependencies'] : []),
    ];
  };
  return ordered.flatMap((task) => {
    const dependencies = dependenciesOf(task);
    const calls = [];
    if (dependencies.every(Boolean) && dependencies.some((dependency) => ran.has(dependency)))
      for (const dependency of dependencies.filter((name) => !ran.has(name))) {
        calls.push(call(dependency, dependency, false));
        ran.add(dependency);
      }
    const excluded =
      dependencies.length > 0 && dependencies.every((dependency) => ran.has(dependency));
    ran.add(task);
    calls.push(call(task, splitTask(task).target, excluded));
    return calls;
  });
}

// The steps of a row for one phase, each a timed command [stage, command, ...args].
export function rowSteps(row, phase, { projectCommand, dependenciesOf } = {}) {
  if (phase === 'prepare')
    return [
      ...(row.schema ? [['schema', ...SCHEMA_COMMAND]] : []),
      ...row.prepare.map((command) => ['prepare', 'sh', '-c', command]),
    ];
  if (phase === 'browsers')
    return row.browsers.map((directory) => [
      'browser-install',
      'pnpm',
      '--dir',
      directory,
      'exec',
      'playwright',
      'install',
      '--with-deps',
      '--only-shell',
      'chromium',
    ]);
  if (phase === 'targets') {
    if (row.install === 'none')
      return row.tasks.map((task) => {
        const { cwd, command } = projectCommand(task);
        return [splitTask(task).target, 'sh', '-c', `cd ${JSON.stringify(cwd)} && ${command}`];
      });
    return nxCalls(row.tasks, dependenciesOf);
  }
  throw new Error(`unknown phase ${phase}`);
}

// The command of an nx:run-commands target from its project.json, for a row that installs nothing (no Nx to run it).
export function projectJsonCommand(repoRoot, task) {
  const { project, target } = splitTask(task);
  const files = execFileSync('git', ['ls-files', '--', '*project.json'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  for (const file of files) {
    const config = JSON.parse(readFileSync(resolve(repoRoot, file), 'utf8'));
    if (config.name !== project) continue;
    const options = config.targets?.[target]?.options;
    if (config.targets?.[target]?.executor !== 'nx:run-commands' || !options?.command)
      throw new Error(`${task} is not an nx:run-commands target`);
    const cwd = (options.cwd ?? file.replace(/\/?project\.json$/u, '')).replace(
      '{workspaceRoot}',
      '.',
    );
    return { cwd: cwd || '.', command: options.command };
  }
  throw new Error(`${task} has no project.json`);
}

// Nx forks each task with FORCE_COLOR=true unless the environment sets FORCE_COLOR (Nx task environment), so a task's child
// processes would print colored values where the earlier lane steps, which ran the scripts without Nx, printed plain text (an
// API unit test compares a child process's output). The Nx calls of the targets phase therefore run with FORCE_COLOR=0.
export const NX_TASK_COLOR_ENV = Object.freeze({ FORCE_COLOR: '0' });

// The environment of a step: the row environment, and a target's own (`targetEnv`) for its Nx call in the targets phase.
export function stepEnvironment(row, phase, stage, base = process.env) {
  return {
    ...base,
    ...NX_ENV,
    ...(phase === 'targets' && row.install !== 'none' ? NX_TASK_COLOR_ENV : {}),
    ...row.env,
    ...(phase === 'targets' ? (row.targetEnv?.[stage] ?? {}) : {}),
  };
}

function main() {
  const phase = process.argv[2];
  const row = JSON.parse(process.env.CI_ROW ?? '');
  const repoRoot = process.cwd();
  const graph =
    phase === 'targets' && row.install !== 'none' ? loadProjectGraph({ cwd: repoRoot }) : null;
  const steps = rowSteps(row, phase, {
    projectCommand: (task) => projectJsonCommand(repoRoot, task),
    dependenciesOf: (task) => taskDependencies(graph, task),
  });
  for (const [stage, ...command] of steps) {
    const result = spawnSync(
      process.execPath,
      [
        'scripts/ci/lanes/run-timed-command.mjs',
        `--scope=${row.label}`,
        `--stage=${stage}`,
        '--',
        ...command,
      ],
      { stdio: 'inherit', env: stepEnvironment(row, phase, stage) },
    );
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      return;
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
