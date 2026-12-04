import { execFileSync } from 'node:child_process';

// The comparison of a CI run (the pull request base and head, the pushed range, or a bounded fallback), its changed paths
// and the formatting scope. The CI plan (scripts/ci/lanes/ci-plan.mjs) selects the rows for these paths; the lifecycle
// gate reads the same comparison.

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
    // A pull request event names the base branch tip, which can be ahead of the fork point. Nx affected compares from the
    // merge-base, so the comparison does too and a change that only the base branch has is not this change's path.
    let base = directBase;
    try {
      const mergeBase = runGit(['merge-base', directBase, head], cwd);
      if (isSha(mergeBase) && mergeBase !== head) base = mergeBase;
    } catch {
      // Unrelated histories keep the event base.
    }
    return { base, head, strategy: 'event-sha' };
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
