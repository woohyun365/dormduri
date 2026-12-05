import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
import { CI_TARGETS } from './ci-targets.mjs';
import { discoverSuiteTests } from './repo-policy-test-files.mjs';
import { tasksForFiles } from './task-affected.mjs';
import { ciTaskCommands, commandTestFiles } from './test-ownership.mjs';

// The comparison of a CI run (the pull request base and head, the pushed range, or a bounded fallback), its changed paths
// and the formatting scope. The CI plan (scripts/ci/lanes/ci-plan.mjs) selects the rows for these paths; the lifecycle
// gate reads the same comparison. `classifyChanges` answers which policy test suites the CI runs whole for a set of
// changed paths, for the agent review runner (below).

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

// Files that change how Prettier formats or which files it checks, matched at any depth: Prettier and EditorConfig
// resolve configuration upward from each file, Prettier reads .gitignore and .prettierignore by default, Git applies
// .gitattributes (line endings) to every checked-out file, package.json may carry a `prettier` key, and the lockfile
// and workspace catalog pin the Prettier version. A change to any of them re-checks the whole tree.
const FORMATTING_CONFIG_PATTERN =
  /(?:^|\/)(?:\.prettierrc(?:\.[^/]+)?|prettier\.config\.[cm]?[jt]s|\.prettierignore|\.gitignore|\.gitattributes|\.editorconfig|package\.json|package\.yaml|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/u;
// Above this many changed paths a full check costs about the same and keeps the job output small.
export const FORMATTING_CHANGED_PATH_LIMIT = 500;

// The formatting check covers only the changed files when the change list is precise and no changed path can change how
// Prettier formats or which files it checks. The CI plan keeps the full check when it keeps every row for a path that no
// CI target input covers (it may be a new formatting input such as a Prettier plugin) or for a failure.
export function formattingScope(paths) {
  if (paths.length === 0 || paths.length > FORMATTING_CHANGED_PATH_LIMIT) {
    return 'full';
  }
  return paths.some((path) => FORMATTING_CONFIG_PATTERN.test(normalizePath(path)))
    ? 'full'
    : 'changed';
}

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function isSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{7,40}$/i.test(value) && !/^0+$/.test(value);
}

function verifyCommit(candidate, cwd) {
  if (!candidate) {
    return null;
  }

  try {
    const resolved = runGit(['rev-parse', '--verify', `${candidate}^{commit}`], cwd);
    return isSha(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

export function eventComparisonHints({ eventName, event, githubSha }) {
  if (eventName === 'pull_request' || eventName === 'pull_request_target') {
    return {
      base: event.pull_request?.base?.sha,
      head: event.pull_request?.head?.sha ?? githubSha,
      baseRef: event.pull_request?.base?.ref,
    };
  }

  if (eventName === 'push') {
    return {
      base: event.before,
      head: event.after ?? githubSha,
      baseRef: event.repository?.default_branch,
    };
  }

  return {
    base: undefined,
    head: githubSha,
    baseRef: event.repository?.default_branch,
  };
}

export function resolveComparison({ eventName, event, githubSha, cwd = process.cwd() }) {
  const hints = eventComparisonHints({ eventName, event, githubSha });
  const head = verifyCommit(hints.head, cwd) ?? verifyCommit('HEAD', cwd);

  if (!head) {
    throw new Error('변경 비교에 사용할 HEAD commit을 확인하지 못했습니다.');
  }

  const directBase = verifyCommit(hints.base, cwd);
  if (directBase && directBase !== head) {
    return { base: directBase, head, strategy: 'event-sha' };
  }

  for (const reference of [hints.baseRef ? `origin/${hints.baseRef}` : null, hints.baseRef]) {
    const verifiedReference = verifyCommit(reference, cwd);
    if (!verifiedReference || verifiedReference === head) {
      continue;
    }

    try {
      const base = runGit(['merge-base', verifiedReference, head], cwd);
      if (isSha(base) && base !== head) {
        return { base, head, strategy: 'merge-base' };
      }
    } catch {
      // Try the next bounded fallback.
    }
  }

  const parent = verifyCommit(`${head}^`, cwd);
  if (parent) {
    return { base: parent, head, strategy: 'head-parent' };
  }

  const emptyTree = runGit(['hash-object', '-t', 'tree', '/dev/null'], cwd);
  return { base: emptyTree, head, strategy: 'empty-tree' };
}

// --no-renames lists a rename as its deleted source and added destination, so both paths select their rows
// regardless of the diff.renames setting.
export function changedPathsForComparison(comparison, cwd = process.cwd()) {
  const output = execFileSync(
    'git',
    [
      'diff',
      '--name-only',
      '--no-renames',
      '--diff-filter=ACDMRTUXB',
      '-z',
      comparison.base,
      comparison.head,
    ],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  return output.split('\0').filter(Boolean).map(normalizePath);
}

export function summarizeChangedPaths(changedPaths, limit = 100) {
  const sample = changedPaths.slice(0, limit);
  return {
    changed_path_count: changedPaths.length,
    changed_paths_json: JSON.stringify(sample),
    changed_paths_truncated: changedPaths.length > sample.length,
  };
}

const REPOSITORY_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const POLICY_RUNNER = 'scripts/ci/lanes/run-repo-policy.mjs';
const NX_BIN = 'node_modules/.bin/nx';
const POLICY_SUITE_LANES = Object.freeze({
  'repo-policy': 'repoPolicy',
  'agent-workflow': 'agentWorkflow',
});

// The policy suite lanes the CI runs whole for these changed paths, read by the agent review runner's selector
// (the agent harness's evidence selector loads this module by path and calls `classifyChanges`; it sends a test it
// leaves out to the CI only when the lane of the test's suite is on, Owner S6PR-Q16·Q17). The CI runs a suite in several
// tasks (the repository policy runner's `--directory` parts and the agent workflow target), so a lane is on only when the
// paths select every CI task that runs a test of that suite: then the CI runs each of its tests. Nx answers which CI tasks
// read each path (`nx affected --files`), as for the plan of a comparison. A path no CI task reads (a new path, where the
// plan keeps every row) selects no task here, so the lane stays off and the selector keeps those tests local. Nx needs the
// installed workspace, so a checkout without it (such as the pull request run of the CI agent workflow row, which installs
// nothing) gets a refusal;
// the selector reads a refusal as an unreadable adapter and keeps every test it leaves out local (Owner S6PR-Q18).
export function classifyChanges(paths, { cwd = REPOSITORY_ROOT, run, graph } = {}) {
  if ((!run || !graph) && !existsSync(join(cwd, NX_BIN)))
    throw new Error(
      `classifyChanges needs the installed workspace: ${NX_BIN} is missing, and Nx answers which CI tasks read a path`,
    );
  const selected = new Set();
  const files = paths.map(normalizePath);
  for (const tasks of tasksForFiles({ files, cwd, ...(run ? { run } : {}) }).values())
    for (const task of tasks) selected.add(task);
  const context = { repoRoot: realpathSync(cwd) };
  const owners = new Map();
  for (const task of ciTaskCommands(cwd, graph ?? loadProjectGraph({ cwd }), CI_TARGETS))
    if (task.command.includes(POLICY_RUNNER))
      for (const file of commandTestFiles(context, task.cwd, task.command))
        owners.set(file, [...(owners.get(file) ?? []), task.id]);
  return Object.fromEntries(
    Object.entries(POLICY_SUITE_LANES).map(([suite, lane]) => {
      const tests = discoverSuiteTests(cwd, suite);
      const ranByCi = (test) => (owners.get(test) ?? []).some((task) => selected.has(task));
      return [lane, tests.length > 0 && tests.every(ranByCi)];
    }),
  );
}
