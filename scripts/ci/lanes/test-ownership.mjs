// Which CI target runs each tracked test file. Ownership comes from the command a target runs, not from where the file
// sits: Vitest and Playwright list the files their configuration selects, `node --test` expands its patterns, the
// repository policy runner and the infrastructure check runner select their suites, and a pnpm script resolves to its
// command in the package it names. ci-targets.test.mjs requires every tracked test file to run in exactly one CI target.
import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, matchesGlob, relative, resolve, sep } from 'node:path';

import { infraCheckTestCommand } from '../../../infra/tooling/scripts/check/run.mjs';
import { selectTestFiles } from './repo-policy-test-files.mjs';

// Tracked files that are tests by name. A runner may also run files of other names (a Playwright setup project); those
// count when the runner lists them.
export const TEST_FILE_PATTERN = /\.(?:test|spec|e2e-spec)\.[cm]?[jt]sx?$|\.storybook\.ts$/u;

const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=\S*$/u;
const NON_SELECTING_OPTIONS = /^--(?:maxWorkers|shard|coverage|reporter|pool|silent)(?:=|$)/u;

const toRepoPath = (repoRoot, path) => relative(repoRoot, path).split(sep).join('/');

function tokens(segment) {
  // A `${NAME:?message}` expansion stays one word even when its message has spaces.
  const words = segment.match(/'[^']*'|"[^"]*"|(?:\$\{[^}]*\}|[^\s'"])+/gu) ?? [];
  const unquoted = words.map((word) => word.replace(/^(['"])(.*)\1$/u, '$2'));
  while (unquoted.length > 0 && ENV_ASSIGNMENT.test(unquoted[0])) unquoted.shift();
  return unquoted;
}

// pnpm package directories by name, for `pnpm --filter <name>`.
function workspacePackages(repoRoot) {
  const result = spawnSync('git', ['ls-files', '--', 'package.json', '**/package.json'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr}`);
  return result.stdout
    .split('\n')
    .filter(Boolean)
    .map((path) => {
      const directory = path === 'package.json' ? '.' : path.slice(0, -'/package.json'.length);
      return { directory, name: readPackage(repoRoot, directory).name };
    });
}

function readPackage(repoRoot, directory) {
  return JSON.parse(readFileSync(join(repoRoot, directory, 'package.json'), 'utf8'));
}

function filterDirectories(packages, filter) {
  const pattern = new RegExp(
    `^${filter.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replace(/\*/gu, '.*')}$`,
    'u',
  );
  const matched = packages.filter((pkg) => pkg.name && pattern.test(pkg.name));
  if (matched.length === 0) throw new Error(`pnpm --filter ${filter} matches no workspace package`);
  return matched.map((pkg) => pkg.directory);
}

function option(args, names) {
  const index = args.findIndex((arg) => names.includes(arg));
  if (index >= 0) return args[index + 1];
  const inline = args.find((arg) => names.some((name) => arg.startsWith(`${name}=`)));
  return inline?.slice(inline.indexOf('=') + 1);
}

function listVitest(context, cwd, args) {
  const selecting = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (NON_SELECTING_OPTIONS.test(arg)) {
      if (!arg.includes('=') && args[index + 1] && !args[index + 1].startsWith('-')) index += 1;
      continue;
    }
    selecting.push(arg);
  }
  const output = run(context, cwd, 'vitest', ['list', '--filesOnly', ...selecting]);
  return output
    .split('\n')
    .map((line) => line.trim().replace(/^\[[^\]]+\]\s+/u, ''))
    .filter(Boolean)
    .map((file) => toRepoPath(context.repoRoot, resolve(context.repoRoot, cwd, file)));
}

// Playwright selects, per project of its configuration, the files under testDir that a testMatch pattern matches and no
// testIgnore pattern does (a glob, or a regular expression tried on the absolute path). `--list --reporter=json` prints
// that configuration even when a test file fails while it loads (a Storybook spec reads the static build's index at load
// time, and Playwright then lists no file of that configuration), so the selection is read from it rather than from the
// listed suites.
function playwrightPattern(pattern) {
  const regex = /^\/(.*)\/([a-z]*)$/su.exec(pattern);
  if (regex) {
    const expression = new RegExp(regex[1], regex[2]);
    return (absolute) => expression.test(absolute);
  }
  const glob = pattern.includes('/') ? pattern : `**/${pattern}`;
  return (absolute, relativePath) => matchesGlob(relativePath, glob) || matchesGlob(absolute, glob);
}

function listPlaywright(context, cwd, args) {
  const config = option(args, ['-c', '--config']);
  const output = run(
    context,
    cwd,
    'playwright',
    ['test', '--list', '--reporter=json', ...(config ? ['--config', config] : [])],
    { allowFailure: true },
  );
  const report = JSON.parse(output.slice(output.indexOf('{')));
  if (!Array.isArray(report.config?.projects) || report.config.projects.length === 0) {
    throw new Error(`playwright --list in ${cwd} printed no project configuration`);
  }
  context.tracked ??= trackedFiles(context.repoRoot);
  const files = new Set();
  for (const project of report.config.projects) {
    const testDir = toRepoPath(context.repoRoot, project.testDir);
    const matches = project.testMatch.map(playwrightPattern);
    const ignores = project.testIgnore.map(playwrightPattern);
    for (const path of context.tracked) {
      if (!path.startsWith(`${testDir}/`) || path.includes('/node_modules/')) continue;
      const absolute = join(context.repoRoot, path);
      const relativePath = path.slice(testDir.length + 1);
      if (
        matches.some((match) => match(absolute, relativePath)) &&
        !ignores.some((ignore) => ignore(absolute, relativePath))
      )
        files.add(path);
    }
  }
  return [...files];
}

function run(context, cwd, binary, args, { allowFailure = false } = {}) {
  const result = spawnSync(join(context.repoRoot, cwd, 'node_modules/.bin', binary), args, {
    cwd: join(context.repoRoot, cwd),
    encoding: 'utf8',
    env: { ...process.env, CI: 'true', FORCE_COLOR: '0', NO_COLOR: '1' },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 && !(allowFailure && result.stdout.includes('{'))) {
    throw new Error(
      `${binary} ${args.join(' ')} in ${cwd} exited with ${result.status}: ${result.stderr}`,
    );
  }
  return result.stdout;
}

// The repository paths of the test files one shell command runs from `cwd` (a repository-relative directory).
export function commandTestFiles(context, cwd, command, depth = 0) {
  if (depth > 8) throw new Error(`pnpm script nesting too deep at ${command}`);
  // Runners report real paths (a checkout under a symlinked directory such as /tmp on macOS).
  if (depth === 0) context.repoRoot = realpathSync(context.repoRoot);
  const files = [];
  for (const segment of command.split(/&&|\|\||;/u)) {
    const words = tokens(segment.trim());
    if (words.length === 0) continue;
    if (words[0] === 'sh' && words[1] === '-c') {
      files.push(...commandTestFiles(context, cwd, words.slice(2).join(' '), depth + 1));
      continue;
    }
    files.push(...segmentTestFiles(context, cwd, words, depth));
  }
  return files;
}

function segmentTestFiles(context, cwd, words, depth) {
  const [program, ...args] = words;
  if (program === 'vitest') {
    if (args[0] !== 'run')
      throw new Error(`unsupported vitest command in ${cwd}: ${words.join(' ')}`);
    return listVitest(context, cwd, args.slice(1));
  }
  if (program === 'playwright') {
    if (args[0] !== 'test') return [];
    return listPlaywright(context, cwd, args.slice(1));
  }
  if (program === 'node' && args[0] === '--test') {
    return args
      .slice(1)
      .filter((arg) => !arg.startsWith('-'))
      .flatMap((pattern) => globSync(pattern, { cwd: join(context.repoRoot, cwd) }))
      .map((file) => toRepoPath(context.repoRoot, resolve(context.repoRoot, cwd, file)));
  }
  if (program === 'node') {
    const script = toRepoPath(context.repoRoot, resolve(context.repoRoot, cwd, args[0] ?? ''));
    if (script === 'scripts/ci/lanes/run-repo-policy.mjs')
      return selectTestFiles(context.repoRoot, args.slice(1));
    if (script === 'infra/tooling/scripts/check/run.mjs') {
      const tests = infraCheckTestCommand(args[1]);
      return tests ? commandTestFiles(context, tests.cwd, tests.command, depth + 1) : [];
    }
    if (script === 'scripts/ci/lanes/run-timed-command.mjs') {
      const separator = args.indexOf('--');
      return commandTestFiles(context, cwd, args.slice(separator + 1).join(' '), depth + 1);
    }
    return [];
  }
  if (program === 'pnpm') return pnpmTestFiles(context, cwd, args, depth);
  // A test runner started another way (npx, exec) would hide its files from this table.
  if (words.slice(0, 3).some((word) => /^(?:vitest|playwright|jest|mocha)$/u.test(word))) {
    throw new Error(`unsupported test command in ${cwd}: ${words.join(' ')}`);
  }
  return [];
}

function pnpmTestFiles(context, cwd, args, depth) {
  let directories = [cwd];
  const filters = [];
  let index = 0;
  while (index < args.length && args[index].startsWith('-')) {
    if (args[index] === '--dir' || args[index] === '-C') {
      directories = [toRepoPath(context.repoRoot, resolve(context.repoRoot, cwd, args[index + 1]))];
      index += 2;
    } else if (args[index] === '--filter' || args[index] === '-F') {
      filters.push(args[index + 1]);
      index += 2;
    } else {
      index += 1;
    }
  }
  if (filters.length > 0) {
    context.packages ??= workspacePackages(context.repoRoot);
    directories = filters.flatMap((filter) => filterDirectories(context.packages, filter));
  }
  if (args[index] === 'run') index += 1;
  const name = args[index];
  if (name === undefined || ['exec', 'install', 'dlx'].includes(name)) return [];
  const extra = args.slice(index + 1).filter((arg) => arg !== '--');
  return directories.flatMap((directory) => {
    const script = readPackage(context.repoRoot, directory).scripts?.[name];
    if (script === undefined) throw new Error(`pnpm script ${name} is missing in ${directory}`);
    return commandTestFiles(context, directory, [script, ...extra].join(' '), depth + 1);
  });
}

function trackedFiles(repoRoot) {
  const result = spawnSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr}`);
  return result.stdout.split('\n').filter(Boolean);
}

// Every tracked test file with the tasks that run it. `tasks` are `{ id, cwd, command }` (cwd repository-relative).
export function testOwnership(repoRoot, tasks) {
  const context = { repoRoot: realpathSync(repoRoot) };
  const owners = new Map();
  for (const task of tasks) {
    for (const file of new Set(commandTestFiles(context, task.cwd, task.command))) {
      owners.set(file, [...(owners.get(file) ?? []), task.id]);
    }
  }
  const tracked = context.tracked ?? trackedFiles(context.repoRoot);
  const trackedSet = new Set(tracked);
  const testFiles = tracked.filter((path) => TEST_FILE_PATTERN.test(path));
  return {
    owners,
    testFiles,
    unowned: testFiles.filter((file) => !owners.has(file)),
    duplicated: [...owners]
      .filter(([, ids]) => ids.length > 1)
      .sort(([a], [b]) => a.localeCompare(b)),
    untracked: [...owners.keys()]
      .filter((file) => !trackedSet.has(file) || isAbsolute(file))
      .sort(),
  };
}

// The CI tasks of the Nx project graph (nx graph --file output's `graph`) as `{ id, cwd, command }`.
export function ciTaskCommands(repoRoot, graph, ciTargets) {
  return Object.entries(ciTargets).flatMap(([project, targets]) =>
    Object.keys(targets).map((name) => {
      const node = graph.nodes[project];
      const target = node?.data?.targets?.[name];
      if (!target) throw new Error(`${project}:${name} is not in the Nx project graph`);
      const root = node.data.root;
      if (target.executor === 'nx:run-script') {
        const script = readPackage(repoRoot, root).scripts?.[target.options.script];
        if (script === undefined) throw new Error(`${project}:${name} names a missing script`);
        return { id: `${project}:${name}`, cwd: root, command: script };
      }
      if (target.executor === 'nx:run-commands') {
        // Nx writes a `{workspaceRoot}` cwd into the graph as an empty string.
        const cwd = Object.hasOwn(target.options, 'cwd')
          ? target.options.cwd.replace('{workspaceRoot}', '').replace(/^\/+/u, '') || '.'
          : root;
        return { id: `${project}:${name}`, cwd, command: target.options.command };
      }
      throw new Error(
        `${project}:${name} uses executor ${target.executor}, which ownership cannot read`,
      );
    }),
  );
}
