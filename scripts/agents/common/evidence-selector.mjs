// Evidence selector (OSS-RL P7, KNU adapter): which policy test files a change needs, from a read index of the base
// commit. Each test file was run alone under runner-read-trace in an independent clone of the base commit (`index`); a
// test is selected when it is a changed test (R1), its index reads a changed path (R2), it lists a directory in which a
// name comes or goes or asked only whether a directory that comes or goes is there (R3), or its trace is not closed (or
// the test did not exit 0 at the base) and a changed path shares the first two path segments of one of its reads, or it
// has no trace at all and any path changed (R4). A name comes when every head file at or under it was added and goes when
// none is left; a listing of everything below a directory, or one of an index without that mark, is reached by any path
// added or deleted below. The trace does not record the repository root, so a listing of the root selects nothing; a path
// added at the top level stays a gap candidate. Changed paths no indexed test reads are gap candidates. Without an index
// of the round's base commit the selection is every test (low confidence).
// The run plan (`plan`) is what the review runner runs of the selector's target tests: the forced tests (changed tests
// and --add) first, then the selection by (risk × relevance) / max(recorded time, 1s), as many as the four-lane estimate
// keeps within the local limit; every selected test past the limit and every unselected list becomes an evidence gap row
// of the runner evidence (`gaps[]`) with the receiver that checks it before merge (`ci` when the PR's CI runs that test's
// lane, else `post-run`). Without the base index, or with the default `full`, the plan is every target test with no limit
// and no gap. A change off the agent surface (KNU: the `agentSurface` input of nx.json and the agent tests) needs neither
// index nor limit: its plan is the changed tests and --add, and each suite the CI of the change runs is one `ci` gap row
// that names the CI targets. With --ci-source none no CI checks a row, so the rules above hold for every change.
// Choosing tests is an optimization over an open observation space (advisory-policy): the receivers' check before merge,
// not the choice, keeps the result right. review-run still records the selection beside each round
// (`shadow/<reviewId>.json`), which is no reviewer input and decides nothing. Index, shadow records and plans of the
// checkout live under `.artifacts/tools/evidence-selector/` (plans at the runner's --out).
// CI sub-selection (OSS-RL P7 ③a): the agent harness's own CI suite (KNU: agent workflow) runs every test but the closed
// ones the change does not reach. A test leaves the CI run only when the base index has it closed (the trace saw every
// read; runner-read-trace.mjs spawn location rule), exit 0, and no changed path takes it by R1, R2 or R3 (not R4), and
// it reads nothing under node_modules/ when a dependency file changed. That exclusion is an observation-closed decision
// (deterministic-static), not an advisory choice, so it needs no check before merge. The CI runs everything on a dev push
// (full: it builds that commit's index as artifact `evidence-selector-index-<sha>` and reports a failed test the pull
// request selection of the pushed range would have left out), without the base index, on another Node.js version, and
// when a selection device path changed (the selector, the trace and the modules they load, the suite runner, the CI plan
// and workflow). The local run plan resolves --base to the merge-base with HEAD as the CI plan does, and lists the tests
// the CI leaves out as closed and unaffected (`<out stem>.closed.txt`) instead of as gap rows.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md, CI part
// docs/architecture/platform/monorepo-ci.md
//
// Usage: node scripts/agents/common/evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]
// Builds `.artifacts/tools/evidence-selector/index/<sha>.json` in a clone under the system temporary directory and removes
// the clone. Exit 0 = index written, 1 = install or test discovery failed, 2 = input error.
//        node scripts/agents/common/evidence-selector.mjs fetch --base <commit-ish> [--root <repo>]
// Downloads the index the dev push CI run built for the merge-base of --base and HEAD into the same place (`gh`). Exit 0
// = index written, 1 = no index (the reason is named: gh-failed, run-not-found, run-in-progress, artifact-missing,
// index-unreadable, index-schema-mismatch, index-commit-mismatch; with the first line `gh` gave when it failed), 2 =
// input error. run-in-progress: the run has not ended, so fetch again when it has.
//        node scripts/agents/common/evidence-selector.mjs plan --base <commit-ish> --out <file> [--limit <seconds>]
//          [--ci-source after-push|draft-before-review|none] [--add <test>]... [--root <repo>]
// Writes the run plan to --out, each unselected list beside it (`<out stem>.unselected-<receiver>.txt`) and the closed
// unaffected list (`<out stem>.closed.txt`). The summary line of a full plan and of one off the agent surface names its
// reason, with `estimate=unknown` when it read no base index. Exit 0 = plan written, 1 = the plan could not be made (off
// the agent surface: the CI plan did not answer, so no plan is written; a file that was at --out stays and is named), 2 =
// input error.
//        node scripts/agents/common/evidence-selector.mjs ci-targets --base <commit-ish> --out <new .json file>
//          [--root <repo>]
// Writes the targets the CI plan runs for the committed change, from the merge-base of --base and HEAD to HEAD: the names
// the `targets` of a `ci` gaps row are checked against (runner-log-check). They come from the plan function of the CI
// itself (scripts/ci/lanes/ci-plan.mjs). `notices` says when HEAD is in the base already (the CI's empty comparison), when
// the CI runs every target because it cannot place a path, and when uncommitted changes are left out. Exit 0 = list
// written, 1 = the plan could not be made (Nx did not answer: what the CI runs is not known, so no list is written), 2 =
// input error (a base that names no commit or shares none with HEAD, an --out that is there).
// The CI row runs `ciRun` through scripts/ci/lanes/run-repo-policy.mjs when the CI plan hands it a comparison
// (KNU_AGENT_CI).

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { resolveArtifactPath } from '../../artifacts/paths.mjs';
import { basisCommit, logResults } from './evidence-summary.mjs';
import { readGit } from './read-git.mjs';

export const INDEX_SCHEMA = 'evidence-selector-index/v1';
export const SHADOW_SCHEMA = 'evidence-selector-shadow/v1';
export const RUN_PLAN_SCHEMA = 'evidence-selector-run-plan/v1';
export const CI_TARGETS_SCHEMA = 'evidence-selector-ci-targets/v1';
// The local runner limit of the run plan and the shadow record (plugin default and KNU value, 8 minutes).
export const LOCAL_LIMIT_SECONDS = 480;
export const PARALLEL = 4;
// The KNU default of the run plan. Reverting to the full runner is this one value set to 'full'.
export const SELECTION_DEFAULT = 'select';
export const SELECTION_MODES = ['select', 'full'];
// Where a review's CI result comes from: the CI of the pushed commit (core default and KNU value), a draft PR's CI
// before the review, or none (no CI result; every gap is checked by a run before merge).
export const CI_SOURCES = ['after-push', 'draft-before-review', 'none'];
export const CI_SOURCE = 'after-push';
// Relevance of a selection rule; a test takes the largest of its rules.
export const RELEVANCE = { R1: 4, R2: 3, R3: 2, R4: 1 };
// A test whose index reads a setting path or a policy document carries risk 2, any other risk 1.
export const RISK_PREFIXES = [
  '.claude/',
  '.codex/',
  '.agents/',
  'scripts/agents/',
  'docs/policies/',
];
const TEST_TIMEOUT_SECONDS = 1200;
const INSTALL_TIMEOUT_SECONDS = 900;
const TRACE_TOOL = join(dirname(fileURLToPath(import.meta.url)), 'runner-read-trace.mjs');
// The KNU binding's policy test files; another repository without it falls back to tracked *.test.mjs files.
const KNU_TEST_LIST = 'scripts/ci/lanes/repo-policy-test-files.mjs';
// The KNU binding's CI lane classifier: the run plan reads which policy suite lanes a PR's changed paths turn on.
const KNU_CI_CLASSIFIER = 'scripts/ci/lanes/classify-changes.mjs';
// The KNU binding's CI plan: ci-targets reads which targets a pull request's CI runs for a change.
const KNU_CI_PLAN = 'scripts/ci/lanes/ci-plan.mjs';
const KNU_SUITE_LANES = { 'repo-policy': 'repoPolicy', 'agent-workflow': 'agentWorkflow' };
// The KNU binding's CI targets of each policy suite: the targets whose command runs that suite (run-repo-policy.mjs).
export const KNU_SUITE_TARGETS = {
  'repo-policy': [
    'ci-tooling:ci:test',
    'ops-tooling:ci:test',
    'repo-artifacts:ci:test',
    'repo-contracts:ci:test',
    'repo-git:ci:test',
  ],
  'agent-workflow': ['agent-workflow:ci:test'],
};
// The KNU binding's agent surface: the named input of nx.json and the agent tests.
const KNU_SURFACE_FILE = 'nx.json';
const KNU_SURFACE_INPUT = 'agentSurface';
const KNU_AGENT_TESTS = 'scripts/ci/agents/';
// The suite the CI sub-selects (KNU: the agent workflow suite, the agent harness's own CI row).
export const KNU_CI_SUITE = 'agent-workflow';

// CI sub-selection (OSS-RL P7 ③a). Reverting it is this one value set to 'full': the CI row runs the whole suite again.
export const CI_SELECTION = 'select';
// The CI plan hands the row its comparison in this environment variable (scripts/ci/lanes/ci-plan.mjs).
export const CI_CONTEXT_ENV = 'KNU_AGENT_CI';
export const CI_CONTEXT_SCHEMA = 'knu-agent-ci/v1';
// Where the index of a dev push comes from: the artifact of its run of this workflow.
export const INDEX_ARTIFACT_PREFIX = 'evidence-selector-index-';
export const CI_INDEX_WORKFLOW = 'ci.yml';
export const CI_INDEX_BRANCH = 'dev';
// Paths whose change makes the CI run the whole suite (`selectionDevicePaths`): the selector, the trace, the modules
// the selector loads by a string constant (the KNU test list and CI lane classifier), the suite runner, the CI plan and
// row runner, each with its static import closure (computed); the agent target and its Nx configuration, the workflow
// and its actions (they set the Node.js and pnpm versions), and the root package.json (packageManager and engines).
// A test traces the CI selection and checks that every module it loads is one of them.
const CI_DEVICE_ENTRIES = [
  'scripts/agents/common/evidence-selector.mjs',
  'scripts/agents/common/runner-read-trace.mjs',
  KNU_TEST_LIST,
  KNU_CI_CLASSIFIER,
  'scripts/ci/lanes/run-repo-policy.mjs',
  KNU_CI_PLAN,
  'scripts/ci/lanes/run-ci-row.mjs',
];
const CI_DEVICE_FILES = [
  'scripts/ci/agents/project.json',
  'nx.json',
  '.github/workflows/ci.yml',
  'package.json',
];
const CI_DEVICE_PREFIXES = ['.github/actions/'];
// The CI plan's reason for running everything because no target reads a changed path.
const UNCOVERED = 'uncovered-paths';
const isDependencyFile = (path) =>
  path === 'pnpm-lock.yaml' ||
  path === 'pnpm-workspace.yaml' ||
  path === 'package.json' ||
  path.endsWith('/package.json');
const readsNodeModules = (entry) =>
  Object.keys(entry?.reads ?? {}).some(
    (path) => path.startsWith('node_modules/') || path.includes('/node_modules/'),
  );

class InputError extends Error {}

const GIT_OPTIONS = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60000 };
const git = (root, args) =>
  spawnSync('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], GIT_OPTIONS);

// The `evidence-selector` tool kind is not overridable: KNU_ARTIFACTS_DIR leaves both in the checkout, where review-run
// reads the index of the checkout's base.
export const indexPath = (root, sha, environment = process.env) =>
  resolveArtifactPath(root, ['evidence-selector', 'index', `${sha}.json`], environment);
export const shadowPath = (root, reviewId, environment = process.env) =>
  resolveArtifactPath(root, ['evidence-selector', 'shadow', `${reviewId}.json`], environment);

// The paths changed from the base commit to the working tree: modified (M), added (A, untracked included) and deleted
// (D); a rename is a deletion and an addition. Every list of changed paths is read with `-z`: without it Git puts a name
// outside ASCII in quotes, and the name would match no directory.
export function changesSince(root, base) {
  const diff = readGit(
    root,
    ['diff', '--name-status', '--no-renames', '-z', base, '--'],
    GIT_OPTIONS,
  );
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  const changes = nameStatus(diff.stdout);
  const untracked = git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (untracked.status !== 0)
    throw new TypeError(`git ls-files failed: ${untracked.stderr.trim()}`);
  for (const path of untracked.stdout.split('\0').filter(Boolean))
    changes.push({ status: 'A', path });
  return changes;
}

// The changed paths of the PR as its CI reads them: the committed names from the base to HEAD, a rename as both names
// (`--no-renames`, as the CI comparison of scripts/ci/lanes/classify-changes.mjs lists them). Working tree and untracked
// paths are not in the PR CI, so they choose tests (changesSince) but turn no CI lane on.
export function committedPaths(root, base) {
  const diff = git(root, [
    'diff',
    '--name-only',
    '--no-renames',
    '--diff-filter=ACDMRTUXB',
    '-z',
    base,
    'HEAD',
    '--',
  ]);
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  return diff.stdout.split('\0').filter(Boolean);
}

// The committed changes from the base to HEAD with their status, as the CI plan hands them to the CI row: a rename is a
// deletion and an addition (`--no-renames`).
export function committedChanges(root, base) {
  const diff = git(root, [
    'diff',
    '--name-status',
    '--no-renames',
    '--diff-filter=ACDMRTUXB',
    '-z',
    base,
    'HEAD',
    '--',
  ]);
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  return nameStatus(diff.stdout);
}

// `git diff --name-status -z` output as changes: A and D keep their letter, every other status is M.
export function nameStatus(output) {
  const fields = output.split('\0');
  const changes = [];
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const status = fields[index];
    if (!status) break;
    changes.push({
      status: status[0] === 'A' || status[0] === 'D' ? status[0] : 'M',
      path: fields[index + 1],
    });
  }
  return changes;
}

// The merge-base of a commit and HEAD, or null when Git names none.
function sharedCommit(root, sha) {
  const found = git(root, ['merge-base', sha, 'HEAD']);
  const value = found.stdout.trim();
  return found.status === 0 && /^[0-9a-f]{40}$/u.test(value) ? value : null;
}
// The merge-base of a commit and HEAD, the base the CI plan compares a pull request from; the commit itself when it is
// an ancestor of HEAD or when Git names none.
export const mergeBase = (root, sha) => sharedCommit(root, sha) ?? sha;

// The repository modules a set of entry modules loads by relative static imports, re-exports and literal dynamic
// imports. Missing files end the walk.
export function importClosure(root, entries) {
  const seen = new Set();
  const queue = entries.filter((path) => existsSync(join(root, path)));
  const SPECIFIERS = [
    /\b(?:import|export)\s[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/gu,
    /\bimport\s*['"]([^'"]+)['"]/gu,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/gu,
  ];
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    let source;
    try {
      source = readFileSync(join(root, path), 'utf8');
    } catch {
      continue;
    }
    const next = [];
    for (const pattern of SPECIFIERS)
      for (const [, specifier] of source.matchAll(pattern))
        if (specifier.startsWith('./') || specifier.startsWith('../'))
          next.push(relative(root, resolve(root, dirname(path), specifier)));
    for (const candidate of next)
      if (!candidate.startsWith('..') && !seen.has(candidate) && existsSync(join(root, candidate)))
        queue.push(candidate);
  }
  return [...seen].sort();
}

// The selection device paths of a checkout: a change to one of them makes the CI run the whole sub-selected suite.
export function selectionDevicePaths(root) {
  return {
    files: [...new Set([...importClosure(root, CI_DEVICE_ENTRIES), ...CI_DEVICE_FILES])].sort(),
    prefixes: [...CI_DEVICE_PREFIXES],
  };
}

const isDevicePath = (device, path) =>
  device.files.includes(path) || device.prefixes.some((prefix) => path.startsWith(prefix));
// The first changed selection device path, or null.
export const deviceChange = (device, changes) =>
  changes.find((change) => isDevicePath(device, change.path))?.path ?? null;

// The CI sub-selection of a suite: which of its tests the CI runs for the changes from the base index's commit. `full`
// runs every test with the reason; `select` runs every test the base index does not show closed and unaffected and
// names the excluded ones with their reason. Pure: the caller reads the index entries, the changes and the device
// paths. `runtime` is the Node.js version of the run when the caller checks it against the index's (the CI row), and
// `headPaths` the files of the head for the listing rule (selectTests).
export function ciSelection({
  entries,
  indexState = entries ? 'index-current' : 'index-missing',
  indexCommit = null,
  indexRuntime = null,
  changes,
  suiteTests,
  device,
  mode = 'pr',
  defaultMode = CI_SELECTION,
  runtime = null,
  headPaths = null,
}) {
  const all = (reason) => ({ mode: 'full', reason, run: [...suiteTests], excluded: [] });
  if (defaultMode === 'full') return all('default-full');
  if (mode !== 'pr') return all(`${mode}-run`);
  if (!Array.isArray(changes)) return all('changes-unknown');
  const changed = deviceChange(device, changes);
  if (changed) return all(`selection-device-changed: ${changed}`);
  if (!entries) return all(indexState);
  if (runtime !== null && runtime !== indexRuntime) return all('runtime-changed');
  const dependencyChange = changes.some((change) => isDependencyFile(change.path));
  const reached = new Set(
    selectTests(entries, changes, suiteTests, { headPaths })
      .tests.filter(({ rules }) => rules.some((rule) => rule !== 'R4'))
      .map(({ test }) => test),
  );
  const opens = (test) => {
    const entry = entries[test];
    return (
      !entry ||
      entry.reads === null ||
      entry.reads === undefined ||
      entry.closed !== true ||
      entry.exit !== 0 ||
      reached.has(test) ||
      (dependencyChange && readsNodeModules(entry))
    );
  };
  const short = String(indexCommit ?? '').slice(0, 12);
  return {
    mode: 'select',
    reason: 'closed-unaffected-excluded',
    run: suiteTests.filter(opens),
    excluded: suiteTests
      .filter((test) => !opens(test))
      .map((test) => ({
        test,
        reason: `closed in the index of ${short}, exit 0, reads no changed path`,
      })),
  };
}

// The index the dev push CI run of a commit built (artifact `evidence-selector-index-<sha>`), through `gh`. Returns
// { state: 'fetched', runId, value } or { state: <reason>, detail?, runId? } with a named reason and the first line of
// what `gh` said when it failed; it never throws on a missing index. A run that is still going (`runId`) has not uploaded
// its index yet, so it is told apart from an ended run without one, also when another run of the commit ended.
export function fetchIndex(
  root,
  { sha, repository = process.env.GITHUB_REPOSITORY, run = spawnSync } = {},
) {
  const gh = (args) =>
    run('gh', [...args, ...(repository ? ['--repo', repository] : [])], {
      cwd: root,
      encoding: 'utf8',
      timeout: 120000,
    });
  const listed = gh([
    'run',
    'list',
    '--workflow',
    CI_INDEX_WORKFLOW,
    '--branch',
    CI_INDEX_BRANCH,
    '--event',
    'push',
    '--commit',
    sha,
    '--json',
    'databaseId',
    '--limit',
    '20',
  ]);
  const failed = (answer) => Boolean(answer.error) || answer.status !== 0;
  const detailOf = (answer) => {
    const said = String(answer.error?.message || answer.stderr || '').trim();
    return said ? { detail: said.split('\n')[0].trim() } : {};
  };
  if (failed(listed)) return { state: 'gh-failed', ...detailOf(listed) };
  let ids;
  try {
    ids = JSON.parse(listed.stdout).map((entry) => entry.databaseId);
  } catch {
    return { state: 'gh-failed' };
  }
  if (!ids.length) return { state: 'run-not-found' };
  // Asked for a failed download only. An answer that cannot be read leaves the run an ended one.
  const inProgress = (id) => {
    const answer = gh(['run', 'view', String(id), '--json', 'status']);
    if (failed(answer)) return false;
    try {
      const { status } = JSON.parse(answer.stdout);
      return typeof status === 'string' && status !== 'completed';
    } catch {
      return false;
    }
  };
  let missing = { state: 'artifact-missing' };
  let going = null;
  for (const id of ids) {
    const dir = mkdtempSync(join(tmpdir(), 'evidence-selector-fetch-'));
    try {
      const got = gh([
        'run',
        'download',
        String(id),
        '--name',
        `${INDEX_ARTIFACT_PREFIX}${sha}`,
        '--dir',
        dir,
      ]);
      if (failed(got)) {
        if (inProgress(id)) going = { state: 'run-in-progress', runId: id, ...detailOf(got) };
        else missing = { state: 'artifact-missing', ...detailOf(got) };
        continue;
      }
      let value;
      try {
        value = JSON.parse(readFileSync(join(dir, `${sha}.json`), 'utf8'));
      } catch {
        missing = { state: 'index-unreadable' };
        continue;
      }
      if (
        value?.schema !== INDEX_SCHEMA ||
        typeof value.index !== 'object' ||
        value.index === null
      ) {
        missing = { state: 'index-schema-mismatch' };
        continue;
      }
      if (value.commit !== sha) {
        missing = { state: 'index-commit-mismatch' };
        continue;
      }
      return { state: 'fetched', runId: id, value };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return going ?? missing;
}

// The plan of the CI for a comparison (KNU binding), from the module of the checkout.
export async function knuCiPlan(root, { comparison, changedPaths }) {
  const module = await import(pathToFileURL(join(root, KNU_CI_PLAN)).href);
  if (typeof module.planComparison !== 'function')
    throw new TypeError(`${KNU_CI_PLAN}: planComparison is not a function`);
  return module.planComparison({ comparison, changedPaths, cwd: root });
}

// The names of the targets a CI plan runs. A plan that runs everything because it cannot place a changed path is what the
// CI does too; one that runs everything for another reason (Nx did not answer) does not say what the CI runs.
export function ciTargetNames({ rows, failOpen }) {
  if (failOpen && failOpen !== UNCOVERED)
    throw new TypeError(
      `the CI plan could not tell what it runs (${failOpen}), so no target list is written: install the workspace (pnpm install) and run it again`,
    );
  return [...new Set(rows.flatMap((row) => row.tasks))].sort();
}

// The CI target list of the committed change since a base: what `ci-targets` writes.
export async function ciTargets(root, { base, plan = knuCiPlan }) {
  root = realpathSync(root);
  const requested = basisCommit(root, base);
  if (requested === null) throw new InputError(`--base ${base} names no commit`);
  const start = sharedCommit(root, requested);
  if (start === null)
    throw new InputError(
      `--base ${base} shares no commit with HEAD: name the base branch of the pull request, with its history fetched`,
    );
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  const changedPaths = committedChanges(root, start).map(({ path }) => path);
  const answer = await plan(root, { comparison: { base: start, head }, changedPaths });
  const targets = ciTargetNames(answer);
  const uncommitted = changesSince(root, head).length;
  const notices = [
    ...(start === head
      ? [
          'no-change: the base holds HEAD already, so the list is what the CI runs for an empty comparison',
        ]
      : []),
    ...(answer.failOpen
      ? [
          `${answer.failOpen}: the CI cannot place ${answer.uncovered.slice(0, 5).join(', ')}${answer.uncovered.length > 5 ? ` and ${answer.uncovered.length - 5} more` : ''}, so it runs every target`,
        ]
      : []),
    ...(uncommitted
      ? [
          `uncommitted-changes: ${uncommitted} paths are not in the list: commit them and run it again`,
        ]
      : []),
  ];
  return {
    schema: CI_TARGETS_SCHEMA,
    base: start,
    requestedBase: requested,
    head,
    failOpen: answer.failOpen,
    notices,
    targets,
  };
}

// The policy test files of a checkout (KNU binding: REPO_POLICY_SCRIPT_DIRECTORIES).
export async function testFiles(root) {
  const list = join(root, KNU_TEST_LIST);
  if (existsSync(list)) {
    const module = await import(pathToFileURL(list).href);
    return module.discoverScriptTests(root);
  }
  const listed = git(root, ['ls-files', '-z', '--', '*.test.mjs']);
  return listed.stdout.split('\0').filter(Boolean).sort();
}

const ancestors = (path) => {
  const parts = path.split('/');
  return ['', ...parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))];
};
const directoriesOf = (paths) => new Set(paths.flatMap(ancestors));

// The files of a commit with the changes since it applied, sorted: the files of the head a change leads to. Null when
// Git does not list the commit.
export function pathsAfter(root, commit, changes) {
  const listed = git(root, ['ls-tree', '-r', '--name-only', '-z', commit]);
  if (listed.status !== 0) return null;
  const paths = new Set(listed.stdout.split('\0').filter(Boolean));
  for (const { status, path } of changes) if (status === 'D') paths.delete(path);
  for (const { status, path } of changes) if (status === 'A') paths.add(path);
  return [...paths].sort();
}

// The names that come or go with the changes and the directories they are in, from the files of the head: a name comes
// when every head file at or under it was added, and goes when no head file is at or under it.
function changedNames(changes, headPaths) {
  const added = new Set(changes.filter(({ status }) => status === 'A').map(({ path }) => path));
  const held = directoriesOf(headPaths);
  const stood = directoriesOf(headPaths.filter((path) => !added.has(path)));
  const names = new Set();
  const listings = new Set();
  for (const { status, path } of changes) {
    const parents = ancestors(path);
    parents.forEach((parent, index) => {
      const name = parents[index + 1] ?? path;
      const comes = status === 'A' && !stood.has(name);
      const goes = status === 'D' && !held.has(name);
      if (!comes && !goes) return;
      names.add(name);
      listings.add(parent);
    });
  }
  return { names, listings };
}
const prefix = (path) => path.split('/').slice(0, 2).join('/');

// The selection: each selected test file with its rules, and the changed paths no indexed test reads (test files
// aside). The index entry of a test is { reads: { <path>: [kinds] }, recursiveLists, closed }. `headPaths` are the files of
// the head (pathsAfter): with them a listing is reached only when a name right under the directory comes or goes, and the
// question whether a directory is there when that directory does. A listing of everything below the directory
// (`recursiveLists`), an entry from before that mark and a caller without the head files keep the wide rule for a
// listing, a path added or deleted anywhere below; without the head files the question is not seen.
export function selectTests(index, changes, headTests, { headPaths = null } = {}) {
  const selected = new Map();
  const add = (test, rule) => {
    if (!selected.has(test)) selected.set(test, new Set());
    selected.get(test).add(rule);
  };
  const changed = new Set(changes.map((change) => change.path));
  const below = directoriesOf(
    changes.filter(({ status }) => status === 'A' || status === 'D').map(({ path }) => path),
  );
  const { names, listings } = headPaths
    ? changedNames(changes, headPaths)
    : { names: new Set(), listings: below };
  const heads = new Set(headTests);
  for (const path of changed) if (heads.has(path)) add(path, 'R1');
  const read = new Set();
  for (const [test, entry] of Object.entries(index)) {
    // No trace (none was written or it could not be read): the test may read anything, so any change selects it.
    if (entry.reads === null || entry.reads === undefined) {
      if (changed.size) add(test, 'R4');
      continue;
    }
    const reads = entry.reads;
    for (const [path, kinds] of Object.entries(reads)) {
      // A copy of a directory (`cp`·`cpSync`) reads every file under it inside Node, where the trace keeps only the
      // source: a changed path under a copied path is a read of it.
      const asked = kinds.some((kind) => kind !== 'list');
      const hits = changed.has(path) && asked ? [path] : [];
      if (kinds.includes('copy'))
        hits.push(...[...changed].filter((one) => one.startsWith(`${path}/`)));
      if (hits.length) {
        add(test, 'R2');
        for (const one of hits) read.add(one);
      } else if (asked && names.has(path)) {
        // No file of the change is this path, so it is a directory that comes or goes: a test that asked only whether it
        // is there gets another answer.
        add(test, 'R3');
      }
      if (kinds.includes('list')) {
        const wide = !entry.recursiveLists || entry.recursiveLists.includes(path);
        if ((wide ? below : listings).has(path)) add(test, 'R3');
      }
    }
    // A test that failed or stopped at the base may have stopped before some of its reads: its trace is open too.
    if (!entry.closed || (entry.exit ?? 0) !== 0) {
      const prefixes = new Set(Object.keys(reads).map(prefix));
      if ([...changed].some((path) => prefixes.has(prefix(path)))) add(test, 'R4');
    }
  }
  return {
    tests: [...selected]
      .filter(([test]) => heads.has(test))
      .map(([test, rules]) => ({ test, rules: [...rules].sort() }))
      .sort((a, b) => (a.test < b.test ? -1 : 1)),
    unread: [...changed].filter((path) => !read.has(path) && !heads.has(path)).sort(),
  };
}

// The serial time of the selection and the time of running it four at a time (longest first onto the least loaded).
export function estimate(index, tests) {
  const times = tests.map((test) => index[test]?.wall ?? 0).sort((a, b) => b - a);
  const lanes = Array.from({ length: PARALLEL }, () => 0);
  for (const time of times) lanes[lanes.indexOf(Math.min(...lanes))] += time;
  const round = (value) => Math.round(value * 10) / 10;
  return {
    serialSeconds: round(times.reduce((sum, time) => sum + time, 0)),
    parallelSeconds: round(Math.max(0, ...lanes)),
  };
}

function readIndex(root, sha) {
  const path = indexPath(root, sha);
  if (!existsSync(path)) return { state: 'index-missing', path };
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    if (value?.schema !== INDEX_SCHEMA || typeof value.index !== 'object' || value.index === null)
      return { state: 'index-unreadable', path };
    if (value.commit !== sha) return { state: 'index-stale', path, commit: value.commit };
    return {
      state: 'index-current',
      path,
      commit: value.commit,
      index: value.index,
      runtime: value.runtime?.node ?? null,
      source: value.source?.kind ?? null,
    };
  } catch {
    return { state: 'index-unreadable', path };
  }
}

const repositoryPath = (root, file) => {
  if (typeof file !== 'string') return null;
  const path = isAbsolute(file) ? relative(root, file) : file.replace(/^\.\//u, '');
  return path.startsWith('..') ? null : path;
};

// A Vitest summary line in an output that reads as node --test: the Vitest part is not read.
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/gu;
const VITEST_SUMMARY = /^Tests {2}\S/u;
const hasVitestSummary = (content) =>
  content
    .replace(ANSI, '')
    .split(/\r?\n/u)
    .some((line) => VITEST_SUMMARY.test(line.trim()));

// The failed test files of the round's record outputs (node --test and Vitest results), from every failed test of each
// output, not the summary's shortened list. withoutFile counts the failures whose file inside the repository the outputs
// do not show, so the selection cannot be checked against them: a listed failed test without its file; an output whose
// failed count is larger than its failed tests with a file (a filtered Vitest output that keeps only the `×` lines);
// an output with a node test result and a Vitest summary (only the node test part is read); and a record that did not
// exit 0 whose outputs are all of unknown format or unreadable (another reporter, a prefixed recursive run).
// node --test also counts a test whose subtest failed, and lists only the subtest, so a failed subtest under a test()
// counts here too: that round shows no "no miss" (the safe side; the policy tests of this repository have no subtests).
// A miss stays a miss: a failed test whose file is shown is in files whatever else the round hides.
export function failedTestFiles(root, evidence) {
  const files = new Set();
  let withoutFile = 0;
  for (const record of evidence?.records ?? []) {
    let read = 0;
    for (const path of record.outputPaths ?? []) {
      let content;
      try {
        content = readFileSync(join(root, path), 'utf8');
      } catch {
        continue;
      }
      const results = logResults(content, { failedLimit: Infinity });
      if (results.format === 'unknown') continue;
      read += 1;
      let withFile = 0;
      let listedWithout = 0;
      for (const failed of results.failed ?? []) {
        const file = repositoryPath(root, failed.file);
        if (file) {
          files.add(file);
          withFile += 1;
        } else listedWithout += 1;
      }
      withoutFile += Math.max(
        listedWithout,
        typeof results.fail === 'number' ? results.fail - withFile : 0,
      );
      if (results.format === 'node-test' && hasVitestSummary(content)) withoutFile += 1;
    }
    if (Number.isInteger(record.exit) && record.exit !== 0 && read === 0) withoutFile += 1;
  }
  return { files: [...files].sort(), withoutFile };
}

// The shadow record of one review round. It counts toward the default switch only when the index is of the round's
// base commit, the selection is smaller than every test and every failed test of the round names its file; a missed
// test is a failed test file of the round that the selection left out.
export async function shadowRecord(root, { basis, reviewIds, round, evidence }) {
  root = realpathSync(root);
  const base = basisCommit(root, basis);
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim() || null;
  const headTests = await testFiles(root);
  const { files: failed, withoutFile } = failedTestFiles(root, evidence);
  const known = readIndex(root, base ?? '0'.repeat(40));
  const record = {
    schema: SHADOW_SCHEMA,
    reviewIds,
    round,
    basis,
    base,
    head,
    index: {
      path: relative(root, known.path),
      state: base === null ? 'base-not-a-commit' : known.state,
      ...(known.commit ? { commit: known.commit } : {}),
      matchesBase: base !== null && known.state === 'index-current',
    },
    universe: headTests.length,
    limitSeconds: LOCAL_LIMIT_SECONDS,
  };
  if (!record.index.matchesBase) {
    const all = estimate({}, headTests);
    return {
      ...record,
      confidence: 'low',
      reason: `${record.index.state}: every test is selected`,
      selection: { full: true, tests: headTests.length, unread: [] },
      estimate: { ...all, known: false },
      withinLimit: null,
      countsForAcceptance: false,
      failedTests: failed,
      failedWithoutFile: withoutFile,
      missed: [],
      outsideUniverse: failed.filter((file) => !headTests.includes(file)),
    };
  }
  const changes = changesSince(root, base);
  const headPaths = pathsAfter(root, base, changes);
  const selection = selectTests(known.index, changes, headTests, { headPaths });
  const chosen = selection.tests.map((entry) => entry.test);
  const time = estimate(known.index, chosen);
  const full = chosen.length >= headTests.length;
  return {
    ...record,
    confidence: selection.unread.length ? 'medium' : 'high',
    changes: changes.length,
    selection: {
      full,
      tests: chosen.length,
      selected: selection.tests,
      unread: selection.unread,
    },
    estimate: { ...time, known: true },
    withinLimit: time.parallelSeconds <= LOCAL_LIMIT_SECONDS,
    // A failed test without its file may be a miss nobody can see, so that round shows no "no miss".
    countsForAcceptance: !full && withoutFile === 0,
    failedTests: failed,
    failedWithoutFile: withoutFile,
    missed: failed.filter((file) => headTests.includes(file) && !chosen.includes(file)),
    outsideUniverse: failed.filter((file) => !headTests.includes(file)),
  };
}

export async function writeShadowRecord(root, options) {
  const record = await shadowRecord(root, options);
  const path = shadowPath(root, options.reviewIds[0]);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
  return { path: relative(realpathSync(root), path), record };
}

// --- Run plan ---------------------------------------------------------------------------------------------------
const isRiskPath = (path) =>
  RISK_PREFIXES.some((prefix) => path === prefix.slice(0, -1) || path.startsWith(prefix));

// A test's risk: 2 when its index reads a setting path or a policy document, else 1 (also without reads).
export function testRisk(entry) {
  const reads = entry?.reads;
  return reads && Object.keys(reads).some(isRiskPath) ? 2 : 1;
}

// A test's relevance: the largest of its selection rules (R1 4, R2 3, R3 2, R4 1), 0 without one (an --add test).
export const testRelevance = (rules) => Math.max(0, ...rules.map((rule) => RELEVANCE[rule] ?? 0));

const byTest = (a, b) => (a.test < b.test ? -1 : a.test > b.test ? 1 : 0);

// The local list of the run plan from the selection. Forced tests (the changed tests of R1 and --add tests) come first by
// path and stay local even past the limit. The rest come by (risk × relevance) / max(recorded time, 1s), larger first
// (path breaks a tie), and each goes local when the four-lane estimate with it stays within the limit (an estimate of
// exactly the limit is within it); otherwise it is past the limit and the next one is tried.
export function scheduleTests({
  index,
  selected,
  forced = [],
  limitSeconds = LOCAL_LIMIT_SECONDS,
}) {
  const rulesOf = new Map(selected.map(({ test, rules }) => [test, rules]));
  const forcedTests = new Set([
    ...forced,
    ...selected.filter(({ rules }) => rules.includes('R1')).map(({ test }) => test),
  ]);
  const row = (test) => {
    const rules = rulesOf.get(test) ?? [];
    const time = index[test]?.wall;
    return {
      test,
      rules,
      relevance: testRelevance(rules),
      risk: testRisk(index[test]),
      seconds: typeof time === 'number' ? time : null,
      forced: forcedTests.has(test),
    };
  };
  const score = (entry) => (entry.risk * entry.relevance) / Math.max(entry.seconds ?? 0, 1);
  const local = [...forcedTests].map(row).sort(byTest);
  const over = [];
  const rest = selected
    .filter(({ test }) => !forcedTests.has(test))
    .map(({ test }) => row(test))
    .sort((a, b) => score(b) - score(a) || byTest(a, b));
  for (const candidate of rest) {
    const next = estimate(
      index,
      [...local, candidate].map((entry) => entry.test),
    );
    if (next.parallelSeconds <= limitSeconds) local.push(candidate);
    else over.push(candidate);
  }
  return {
    local,
    over,
    estimate: estimate(
      index,
      local.map((entry) => entry.test),
    ),
  };
}

// Who checks a test the run plan leaves out, before merge: the PR's CI when the CI result source exists and the CI lane
// adapter says the PR's changed paths turn that test's lane on; otherwise a run of that test after the review starts
// (post-run, before merge). No adapter, or one that cannot answer, is post-run.
export function gapReceiver({ ciSource, lanes, test }) {
  if (!(ciSource === 'after-push' || ciSource === 'draft-before-review') || !lanes)
    return 'post-run';
  try {
    return lanes.laneOn(test) === true ? 'ci' : 'post-run';
  } catch {
    return 'post-run';
  }
}

// The CI lane adapter of the KNU binding: the suite of a target test (`testSuite`) and the policy suite lanes a PR's
// changed paths turn on (`classifyChanges`, flags repoPolicy and agentWorkflow). It imports the CI's own modules as the
// selector imports the test list, and only reads them. The Nx widening of the CI is not seen, so a lane it would add is
// off here (post-run): the safe side. A test of the sub-selected suite (KNU_CI_SUITE) has its lane on only when the CI
// sub-selection of the same index and changes (`ciRun`: { mode: 'full' } or { mode: 'select', run: Set }) runs it;
// without that selection (`ciRun` null) the adapter cannot say, so it is off.
export async function knuCiLanes(root, paths, { ciRun = { mode: 'full' } } = {}) {
  const load = (path) => import(pathToFileURL(join(root, path)).href);
  const classifier = await load(KNU_CI_CLASSIFIER);
  const list = await load(KNU_TEST_LIST);
  if (typeof classifier.classifyChanges !== 'function' || typeof list.testSuite !== 'function')
    throw new TypeError(
      `${KNU_CI_CLASSIFIER} classifyChanges or ${KNU_TEST_LIST} testSuite is not a function`,
    );
  const classified = classifier.classifyChanges(paths);
  const flags = Object.fromEntries(
    Object.values(KNU_SUITE_LANES).map((flag) => [flag, classified?.[flag] === true]),
  );
  const suiteOf = (test) => list.testSuite(test);
  const ciRuns = (test) =>
    ciRun?.mode === 'full' || (ciRun?.mode === 'select' && ciRun.run.has(test));
  return {
    adapter: 'knu',
    flags,
    suiteOf,
    laneOn: (test) =>
      flags[KNU_SUITE_LANES[suiteOf(test)]] === true &&
      (suiteOf(test) !== KNU_CI_SUITE || ciRuns(test)),
  };
}

// The KNU binding's CI sub-selection for a run plan: the sub-selected suite's tests among the head tests
// (KNU_TEST_LIST testSuite) and the selection the CI row makes for them from the same index (the run plan takes only an
// index the CI built) and the committed changes.
export async function knuCiSelection(root, { entries, indexCommit, changes, headTests }) {
  const list = await import(pathToFileURL(join(root, KNU_TEST_LIST)).href);
  if (typeof list.testSuite !== 'function')
    throw new TypeError(`${KNU_TEST_LIST} testSuite is not a function`);
  const suiteTests = headTests.filter((test) => list.testSuite(test) === KNU_CI_SUITE);
  return {
    suite: KNU_CI_SUITE,
    ...ciSelection({
      entries,
      indexCommit,
      changes,
      suiteTests,
      device: selectionDevicePaths(root),
      headPaths: pathsAfter(root, indexCommit, changes),
    }),
  };
}

// Whether one of the paths is on the agent surface (KNU binding): the `agentSurface` input of nx.json, whose entries are a
// file or everything under a directory, and the agent tests. It throws when it cannot read the input or one of its
// entries. Always answering true gives every change the rules of the read index again.
export function knuAgentSurface(root, paths) {
  const input = JSON.parse(readFileSync(join(root, KNU_SURFACE_FILE), 'utf8')).namedInputs?.[
    KNU_SURFACE_INPUT
  ];
  if (!Array.isArray(input) || !input.length)
    throw new TypeError(
      `${KNU_SURFACE_FILE}: namedInputs.${KNU_SURFACE_INPUT} is no list of paths`,
    );
  const files = new Set();
  const directories = [KNU_AGENT_TESTS];
  for (const entry of input) {
    const [, path, below] =
      /^\{workspaceRoot\}\/([^*?[\]{}!]+?)(\/\*\*\/\*)?$/u.exec(String(entry)) ?? [];
    if (!path)
      throw new TypeError(
        `${KNU_SURFACE_FILE}: ${KNU_SURFACE_INPUT} entry ${JSON.stringify(entry)} is neither a file nor a directory`,
      );
    if (below) directories.push(`${path}/`);
    else files.add(path);
  }
  return paths.some(
    (path) => files.has(path) || directories.some((directory) => path.startsWith(directory)),
  );
}

// What the surface function says of a change: the paths of the working tree and the committed ones. One that cannot
// answer counts as touched, so the plan keeps the rules of the read index.
async function surfaceState(root, base, surface) {
  try {
    const paths = new Set([
      ...changesSince(root, base).map(({ path }) => path),
      ...committedPaths(root, base),
    ]);
    return { state: 'read', touched: (await surface(root, [...paths])) !== false };
  } catch (error) {
    return { state: 'unreadable', error: String(error?.message ?? error).slice(0, 240) };
  }
}

// The run plan of a change off the agent surface: the changed tests and --add run locally, and each suite whose targets
// the CI runs for the change is one gap row the CI checks. It reads no index. A suite the CI does not run has no row: the
// change does not reach its inputs. When the CI plan does not answer there is no plan (ciTargets throws).
async function offSurfacePlan(root, { plan, add, headTests, ciPlan, suiteTargets }) {
  const { targets, notices } = await ciTargets(root, { base: plan.requestedBase, plan: ciPlan });
  const changes = changesSince(root, plan.base);
  const { tests: selected } = selectTests({}, changes, headTests);
  const { local } = scheduleTests({ index: {}, selected, forced: add });
  const gaps = Object.entries(suiteTargets).flatMap(([suite, names]) => {
    const runs = names.filter((name) => targets.includes(name));
    if (!runs.length) return [];
    return [
      {
        check: `${suite} suite: ${runs.join(', ')}`,
        reason:
          'no agent surface path changed: the CI of this change runs these targets, and they may run part of the suite only',
        receiver: 'ci',
      },
    ];
  });
  return {
    plan: {
      ...plan,
      mode: 'select',
      reason: 'no-agent-surface',
      changes: changes.length,
      changedPaths: committedPaths(root, plan.base),
      lanes: { state: 'not-used' },
      ci: { state: 'read', targets, notices },
      local,
      estimate: {
        ...estimate(
          {},
          local.map(({ test }) => test),
        ),
        known: false,
      },
      withinLimit: null,
      gaps,
      unselected: {},
      // Not counted without the index: the agent row of the CI names the tests it leaves out.
      closedUnaffected: { list: null, tests: [] },
      unread: [],
    },
    lists: {},
  };
}

const RECEIVER_ORDER = ['ci', 'post-run'];

// The repository path of a file the plan writes, or the absolute path when it is outside the repository.
function planPath(roots, out) {
  const target = resolve(roots[0], out);
  const inside = roots
    .map((root) => relative(root, target))
    .find((path) => path !== '' && !path.startsWith('..') && !isAbsolute(path));
  return inside ?? target;
}

// The run plan of a review round. A change off the agent surface (`surface`) leaves the suites to its CI
// (offSurfacePlan), unless there is no CI result (`ciSource: 'none'`) or the default is full. Any other change: the base
// index's selection split into the local list and gap rows, or every target test (`mode: full`) without the base index or
// with the default full. Returns the plan and the unselected lists ({ <path>: [tests] }) the gap rows name; writeRunPlan
// writes them.
export async function runPlan(
  root,
  {
    base,
    out,
    limitSeconds = LOCAL_LIMIT_SECONDS,
    ciSource = CI_SOURCE,
    add = [],
    defaultMode = SELECTION_DEFAULT,
    lanes = knuCiLanes,
    ciSelect = knuCiSelection,
    surface = knuAgentSurface,
    ciPlan = knuCiPlan,
    suiteTargets = KNU_SUITE_TARGETS,
  },
) {
  const roots = [resolve(root), realpathSync(root)];
  root = roots[1];
  if (!SELECTION_MODES.includes(defaultMode))
    throw new InputError(`the default is one of ${SELECTION_MODES.join(', ')}`);
  if (!CI_SOURCES.includes(ciSource))
    throw new InputError(`--ci-source is one of ${CI_SOURCES.join(', ')}`);
  if (!(Number.isFinite(limitSeconds) && limitSeconds > 0))
    throw new InputError('--limit is a positive number of seconds');
  const requested = basisCommit(root, base);
  if (requested === null) throw new InputError(`--base ${base} names no commit`);
  // The CI plan compares a pull request from the merge-base of its base and head, and so does the run plan.
  const sha = mergeBase(root, requested);
  const headTests = await testFiles(root);
  const heads = new Set(headTests);
  for (const test of add)
    if (!heads.has(test))
      throw new InputError(`--add ${test} is not a target test of the selector`);
  const start = {
    schema: RUN_PLAN_SCHEMA,
    base: sha,
    requestedBase: requested,
    head: git(root, ['rev-parse', 'HEAD']).stdout.trim() || null,
    defaultMode,
  };
  const where = relative(root, indexPath(root, sha));
  const touches =
    defaultMode === 'full' || ciSource === 'none'
      ? { state: 'not-used' }
      : await surfaceState(root, sha, surface);
  const rest = { universe: headTests.length, limitSeconds, ciSource, surface: touches };
  if (touches.touched === false)
    return offSurfacePlan(root, {
      plan: { ...start, index: { path: where, state: 'not-read', matchesBase: false }, ...rest },
      add,
      headTests,
      ciPlan,
      suiteTargets,
    });
  // The base index is the one the dev push CI run of the base built (`fetch` writes it with `source.kind: 'ci'`): the CI
  // sub-selection of the agent workflow suite and its recorded times come from that index, so the plan reads no other. An
  // index `index` built here reads as none (`index-not-from-ci`) and the round runs every target test.
  const read = readIndex(root, sha);
  const known =
    read.state === 'index-current' && read.source !== 'ci'
      ? { ...read, state: 'index-not-from-ci' }
      : read;
  const stem = planPath(roots, out).replace(/\.json$/u, '');
  const plan = {
    ...start,
    index: {
      path: where,
      state: known.state,
      ...(known.commit ? { commit: known.commit } : {}),
      matchesBase: known.state === 'index-current',
    },
    ...rest,
  };
  if (defaultMode === 'full' || known.state !== 'index-current') {
    const index = known.index ?? {};
    return {
      plan: {
        ...plan,
        mode: 'full',
        reason: defaultMode === 'full' ? 'default-full' : known.state,
        lanes: { state: 'not-used' },
        local: headTests.map((test) => ({
          test,
          seconds: typeof index[test]?.wall === 'number' ? index[test].wall : null,
        })),
        estimate: { ...estimate(index, headTests), known: known.state === 'index-current' },
        withinLimit: null,
        gaps: [],
        unselected: {},
        closedUnaffected: { list: null, tests: [] },
        unread: [],
      },
      lists: {},
    };
  }
  const changes = changesSince(root, sha);
  const headPaths = pathsAfter(root, sha, changes);
  const selection = selectTests(known.index, changes, headTests, { headPaths });
  const scheduled = scheduleTests({
    index: known.index,
    selected: selection.tests,
    forced: add,
    limitSeconds,
  });
  let adapter = null;
  let laneState;
  let lanePaths = null;
  // The CI row's sub-selection from the same index and the committed changes: the tests it leaves out are closed and
  // unaffected, no gap; a selection that cannot be made leaves that suite's lane off.
  let ci = null;
  let ciState;
  try {
    lanePaths = committedPaths(root, sha);
    ci = await ciSelect(root, {
      entries: known.index,
      indexCommit: known.commit,
      changes: committedChanges(root, sha),
      headTests,
    });
    ciState = {
      state: 'read',
      suite: ci.suite,
      mode: ci.mode,
      reason: ci.reason,
      run: ci.run.length,
      excluded: ci.excluded.length,
    };
  } catch (error) {
    ciState = { state: 'unreadable', error: String(error?.message ?? error).slice(0, 240) };
  }
  try {
    lanePaths ??= committedPaths(root, sha);
    adapter = await lanes(root, lanePaths, {
      ciRun:
        ci?.mode === 'full'
          ? { mode: 'full' }
          : ci?.mode === 'select'
            ? { mode: 'select', run: new Set(ci.run) }
            : null,
    });
    laneState = {
      state: 'read',
      ...(adapter?.flags ? { flags: adapter.flags } : {}),
      paths: lanePaths.length,
    };
  } catch (error) {
    laneState = { state: 'unreadable', error: String(error?.message ?? error).slice(0, 240) };
  }
  const receiverOf = (test) => gapReceiver({ ciSource, lanes: adapter, test });
  const gaps = scheduled.over.map((entry) => ({
    check: entry.test,
    reason: `selected (${entry.rules.join(', ')}) but past the local limit of ${limitSeconds}s (4-lane estimate)`,
    receiver: receiverOf(entry.test),
  }));
  const chosen = new Set([...scheduled.local, ...scheduled.over].map((entry) => entry.test));
  const closedUnaffected =
    ci?.mode === 'select'
      ? ci.excluded.map((entry) => entry.test).filter((test) => !chosen.has(test))
      : [];
  const closedSet = new Set(closedUnaffected);
  const lists = {};
  const closedList = closedUnaffected.length ? `${stem}.closed.txt` : null;
  if (closedList) lists[closedList] = closedUnaffected;
  for (const receiver of RECEIVER_ORDER) {
    const tests = headTests.filter(
      (test) => !chosen.has(test) && !closedSet.has(test) && receiverOf(test) === receiver,
    );
    if (!tests.length) continue;
    const path = `${stem}.unselected-${receiver}.txt`;
    lists[path] = tests;
    gaps.push({
      check: `${tests.length} target tests the selector did not select (list ${path})`,
      reason: `no selection rule (R1-R4) took them from the read index of base ${sha.slice(0, 12)}`,
      receiver,
    });
  }
  return {
    plan: {
      ...plan,
      mode: 'select',
      confidence: selection.unread.length ? 'medium' : 'high',
      changes: changes.length,
      changedPaths: lanePaths ?? [],
      lanes: laneState,
      ci: ciState,
      local: scheduled.local,
      estimate: {
        ...scheduled.estimate,
        known: true,
        unknownTimes: scheduled.local
          .filter((entry) => entry.seconds === null)
          .map((entry) => entry.test),
      },
      withinLimit: scheduled.estimate.parallelSeconds <= limitSeconds,
      gaps,
      unselected: Object.fromEntries(
        Object.entries(lists)
          .filter(([path]) => path !== closedList)
          .map(([path, tests]) => [path, tests.length]),
      ),
      closedUnaffected: { list: closedList, tests: closedUnaffected },
      unread: selection.unread,
    },
    lists,
  };
}

export async function writeRunPlan(root, options) {
  const { plan, lists } = await runPlan(root, options);
  const roots = [resolve(root), realpathSync(root)];
  const target = resolve(roots[0], options.out);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(plan, null, 2)}\n`);
  for (const [path, tests] of Object.entries(lists))
    writeFileSync(resolve(roots[1], path), `${tests.join('\n')}\n`);
  return { path: planPath(roots, options.out), plan, lists };
}

// --- Index ------------------------------------------------------------------------------------------------------
// One index entry from a trace and its log: wall seconds and exit, node --test counts, reads with their kinds, the
// calls the trace could not observe and the non-node spawns. A test is closed when the trace saw every read.
export function indexEntry({ wall, exit, trace, log }) {
  const entry = { wall: Math.round(wall * 100) / 100, exit };
  if (trace && Array.isArray(trace.reads)) {
    entry.reads = Object.fromEntries(trace.reads.map((read) => [read.path, read.kinds]));
    if (Array.isArray(trace.recursiveLists)) entry.recursiveLists = trace.recursiveLists;
    entry.unobserved = trace.unobserved ?? [];
    entry.nonNodeSpawns = trace.nonNodeSpawns ?? 0;
    entry.closedSpawns = trace.closedSpawns ?? 0;
  } else entry.reads = null;
  const results = log === null ? { format: 'unknown' } : logResults(log);
  entry.tests = results.tests ?? null;
  entry.fail = results.fail ?? null;
  entry.closed = entry.reads !== null && !entry.unobserved.length && entry.nonNodeSpawns === 0;
  return entry;
}

// Each test runs on its own, as the top-level run it is in the runner, even when the index is built under a test
// runner (whose context would make the child report to it). The CI row's comparison and its token for the index
// download are the selector's, not the tests'.
const testEnvironment = (base = process.env) => {
  const environment = { ...base };
  delete environment.NODE_TEST_CONTEXT;
  delete environment[CI_CONTEXT_ENV];
  delete environment.GH_TOKEN;
  return environment;
};

function runTraced(clone, raw, header, file) {
  const slug = file.replaceAll('/', '__');
  const trace = join(raw, 'trace', `${slug}.json`);
  const log = join(raw, 'log', `${slug}.log`);
  const started = process.hrtime.bigint();
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        TRACE_TOOL,
        '--header',
        header,
        '--out',
        trace,
        '--log',
        log,
        '--root',
        clone,
        '--',
        process.execPath,
        '--test',
        file,
      ],
      { cwd: clone, stdio: 'ignore', env: testEnvironment(), detached: true },
    );
    // The wrapper leads its own process group, so the limit stops the traced test runner too, not only the wrapper.
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }, TEST_TIMEOUT_SECONDS * 1000);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const wall = Number(process.hrtime.bigint() - started) / 1e9;
      let traced = null;
      let text = null;
      try {
        traced = JSON.parse(readFileSync(trace, 'utf8'));
      } catch {
        traced = null;
      }
      try {
        text = readFileSync(log, 'utf8');
      } catch {
        text = null;
      }
      done([
        file,
        indexEntry({ wall, exit: code ?? (signal ? 128 : 1), trace: traced, log: text }),
      ]);
    });
  });
}

async function pool(items, size, work) {
  const results = [];
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const item = items[next++];
      results.push(await work(item));
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, lane));
  return results;
}

// The index of a commit from its checkout: each test file run alone under the read trace, `concurrency` at a time, its
// trace and log under `raw`. The Node.js version of the run is part of the index: the CI row runs the whole suite when
// its own version differs.
async function traceTests({ root, sha, tests, concurrency, raw, source }) {
  mkdirSync(join(raw, 'trace'), { recursive: true });
  mkdirSync(join(raw, 'log'), { recursive: true });
  const header = `evidence-selector index ${sha} sha256:${createHash('sha256').update(sha).digest('hex')}`;
  const entries = await pool(tests, concurrency, (file) => runTraced(root, raw, header, file));
  const index = Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
  return {
    schema: INDEX_SCHEMA,
    commit: sha,
    generatedAt: new Date().toISOString(),
    parallel: concurrency,
    files: tests.length,
    closed: Object.values(index).filter((entry) => entry.closed).length,
    wallSum: Math.round(Object.values(index).reduce((sum, entry) => sum + entry.wall, 0) * 10) / 10,
    runtime: { node: process.version },
    source,
    index,
  };
}

export async function buildIndex({ root, base, concurrency = PARALLEL, log = () => {} }) {
  root = realpathSync(root);
  const sha = basisCommit(root, base);
  if (sha === null) throw new InputError(`--base ${base} names no commit`);
  const work = mkdtempSync(join(tmpdir(), 'evidence-selector-index-'));
  const clone = join(work, 'clone');
  const raw = join(work, 'raw');
  try {
    const cloned = spawnSync(
      'git',
      ['clone', '--quiet', '--no-local', '--no-checkout', root, clone],
      {
        encoding: 'utf8',
      },
    );
    if (cloned.status !== 0) throw new Error(`git clone failed: ${cloned.stderr.trim()}`);
    const checkout = git(clone, ['checkout', '--quiet', '--detach', sha]);
    if (checkout.status !== 0) throw new Error(`git checkout failed: ${checkout.stderr.trim()}`);
    if (existsSync(join(clone, 'pnpm-lock.yaml'))) {
      const install = spawnSync(
        'pnpm',
        ['install', '--frozen-lockfile', '--offline', '--ignore-scripts'],
        { cwd: clone, encoding: 'utf8', timeout: INSTALL_TIMEOUT_SECONDS * 1000 },
      );
      if (install.status !== 0)
        throw new Error(`pnpm install failed (${install.status ?? install.signal})`);
    }
    const tests = await testFiles(clone);
    if (!tests.length) throw new Error('no test files');
    log(`clone ${sha} tests ${tests.length}`);
    const value = await traceTests({
      root: clone,
      sha,
      tests,
      concurrency,
      raw,
      source: { kind: 'local' },
    });
    const path = indexPath(root, sha);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(value)}\n`);
    return {
      path: relative(root, path),
      commit: sha,
      files: value.files,
      closed: value.closed,
      wallSum: value.wallSum,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// --- CI row -----------------------------------------------------------------------------------------------------
// The index file the dev push run of the CI row writes; .github/workflows/ci.yml uploads it as
// `evidence-selector-index-<sha>`.
export const ciIndexOutput = (sha, environment = process.env) =>
  join(environment.RUNNER_TEMP || tmpdir(), 'evidence-selector-index', `${sha}.json`);

// The comparison the CI plan hands the CI row (KNU_AGENT_CI): { schema, mode: 'pr' | 'full', base, head, strategy,
// changes: [{ status, path }] | null }. Anything else reads as no comparison.
export function readCiContext(text) {
  try {
    const value = JSON.parse(text);
    if (value?.schema !== CI_CONTEXT_SCHEMA || !['pr', 'full'].includes(value.mode)) return null;
    return {
      mode: value.mode,
      base:
        typeof value.base === 'string' && /^[0-9a-f]{40}$/u.test(value.base) ? value.base : null,
      head: typeof value.head === 'string' ? value.head : null,
      // An entry it does not know makes the changes unknown (the whole suite runs), never a shorter list.
      changes:
        Array.isArray(value.changes) &&
        value.changes.every(
          (change) => typeof change?.path === 'string' && ['A', 'D', 'M'].includes(change?.status),
        )
          ? value.changes
          : null,
    };
  } catch {
    return null;
  }
}

// The dev push report: a failed test of the sub-selected suite that the pull request selection of the pushed range
// (the same rule over the index of the push's `before` commit) would have left out is missed. Without that index or a
// known range nothing is checked.
export function missReport({
  failed,
  before,
  changes,
  suiteTests,
  device,
  fetched,
  runtime = null,
  headPaths = null,
}) {
  if (!before || !Array.isArray(changes))
    return { state: 'not-checked', reason: 'no-pushed-range', missed: [] };
  if (fetched?.state !== 'fetched')
    return { state: 'not-checked', reason: fetched?.state ?? 'index-not-fetched', missed: [] };
  const selection = ciSelection({
    entries: fetched.value.index,
    indexCommit: before,
    indexRuntime: fetched.value.runtime?.node ?? null,
    changes,
    suiteTests,
    device,
    runtime,
    headPaths,
  });
  const run = new Set(selection.run);
  return {
    state: 'checked',
    selection: selection.mode,
    reason: selection.reason,
    missed: failed.filter((test) => !run.has(test)),
  };
}

// The CI row of the sub-selected suite (scripts/ci/lanes/run-repo-policy.mjs calls it with the suite's test files and
// the KNU_AGENT_CI text). A pull request run takes the base index of the dev push run and runs the CI sub-selection; a
// dev push run (full) runs every target test under the read trace as that commit's index, fails on a failed suite test
// and reports the missed ones. Both run `concurrency` test files at a time and write the step summary. Returns the exit
// of the row.
export async function ciRun({
  root,
  tests,
  context: text,
  environment = process.env,
  fetch = fetchIndex,
  run = spawnSync,
  out = console.log,
  concurrency = PARALLEL,
}) {
  root = realpathSync(root);
  const context = readCiContext(text);
  const head = git(root, ['rev-parse', 'HEAD']).stdout.trim();
  const device = selectionDevicePaths(root);
  // The files of the checkout. A pull request run checks out the merge with the base branch, so a directory the change
  // and the base branch both added since the merge-base is no new name here; the dev push run after the merge sees it.
  const headPaths = pathsAfter(root, 'HEAD', []);
  const lines = ['### Agent workflow test selection'];
  const summary = () => {
    out(lines.join('\n'));
    if (environment.GITHUB_STEP_SUMMARY)
      appendFileSync(environment.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  };
  const fetchFor = (sha) => fetch(root, { sha, repository: environment.GITHUB_REPOSITORY });
  if (context?.mode === 'full') {
    const all = await testFiles(root);
    const raw = mkdtempSync(join(tmpdir(), 'evidence-selector-ci-'));
    try {
      const value = await traceTests({
        root,
        sha: head,
        tests: all,
        concurrency,
        raw,
        source: { kind: 'ci', runId: environment.GITHUB_RUN_ID ?? null },
      });
      const output = ciIndexOutput(head, environment);
      mkdirSync(dirname(output), { recursive: true });
      writeFileSync(output, `${JSON.stringify(value)}\n`);
      for (const test of all) {
        const entry = value.index[test];
        out(`${entry.exit === 0 ? 'ok' : 'not ok'} ${test} ${entry.wall}s exit=${entry.exit}`);
      }
      const failed = tests.filter((test) => (value.index[test]?.exit ?? 1) !== 0);
      for (const test of failed) {
        out(`--- ${test}`);
        try {
          out(readFileSync(join(raw, 'log', `${test.replaceAll('/', '__')}.log`), 'utf8'));
        } catch {
          out('(no log)');
        }
      }
      const others = all.filter((test) => !tests.includes(test) && value.index[test].exit !== 0);
      const before = context.base;
      const report = missReport({
        failed,
        before,
        changes: context.changes,
        suiteTests: tests,
        device,
        fetched: before && Array.isArray(context.changes) ? fetchFor(before) : null,
        runtime: process.version,
        headPaths,
      });
      lines.push(
        `- mode: full (dev push): every target test ran alone under the read trace for the index of ${head.slice(0, 12)}`,
        `- index: ${value.files} files, ${value.closed} closed, artifact ${INDEX_ARTIFACT_PREFIX}${head}`,
        `- failed suite tests: ${failed.length ? failed.map((test) => `\`${test}\``).join(', ') : 'none'}`,
        `- failed tests of other suites under the read trace (this row does not fail on them; their own rows run them without the trace): ${others.length ? others.map((test) => `\`${test}\``).join(', ') : 'none'}`,
        report.state === 'checked'
          ? `- missed by the pull request selection of ${before.slice(0, 12)}..${head.slice(0, 12)} (${report.selection}${report.selection === 'full' ? `, ${report.reason}` : ''}): ${report.missed.length ? report.missed.map((test) => `\`${test}\``).join(', ') : 'none'}`
          : `- missed by the pull request selection: not checked (${report.reason})`,
      );
      summary();
      return failed.length ? 1 : 0;
    } finally {
      rmSync(raw, { recursive: true, force: true });
    }
  }
  const changes = context?.changes ?? null;
  const fetched =
    CI_SELECTION === 'select' && changes && context.base && !deviceChange(device, changes)
      ? fetchFor(context.base)
      : null;
  const selection = ciSelection({
    entries: fetched?.state === 'fetched' ? fetched.value.index : null,
    indexState: fetched?.state ?? 'index-not-fetched',
    indexCommit: context?.base ?? null,
    indexRuntime: fetched?.state === 'fetched' ? (fetched.value.runtime?.node ?? null) : null,
    changes,
    suiteTests: tests,
    device,
    runtime: process.version,
    headPaths,
  });
  lines.push(
    `- mode: ${selection.mode === 'full' ? `full (${selection.reason})` : 'select'}`,
    `- comparison: ${context?.base ?? 'unknown'}..${context?.head ?? head} (${changes ? `${changes.length} changed paths` : 'changes unknown'})`,
    `- base index: ${fetched?.state === 'fetched' ? `${INDEX_ARTIFACT_PREFIX}${context.base} (run ${fetched.runId})` : (fetched?.state ?? 'not fetched')}`,
    `- ran: ${selection.run.length} of ${tests.length} tests`,
    `- excluded: ${selection.excluded.length} (closed in the base index, exit 0, read no changed path)`,
    ...selection.excluded.map((entry) => `  - \`${entry.test}\``),
  );
  summary();
  if (!selection.run.length) return 0;
  const result = run(
    process.execPath,
    ['--test', `--test-concurrency=${concurrency}`, ...selection.run],
    { cwd: root, stdio: 'inherit', env: testEnvironment(environment) },
  );
  return result.status ?? 1;
}

async function fetchCommand(argv, { cwd, out, error, fetch = fetchIndex }) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: { base: { type: 'string' }, root: { type: 'string' } },
    }));
    if (!values.base) throw new InputError('--base is required');
  } catch (caught) {
    error(caught.message);
    return 2;
  }
  const root = realpathSync(resolve(cwd, values.root ?? '.'));
  const requested = basisCommit(root, values.base);
  if (requested === null) {
    error(`--base ${values.base} names no commit`);
    return 2;
  }
  const sha = mergeBase(root, requested);
  const fetched = fetch(root, { sha });
  if (fetched.state !== 'fetched') {
    error(
      `evidence-selector fetch ${sha} failed: ${fetched.state}${fetched.detail ? `: ${fetched.detail}` : ''}`,
    );
    if (fetched.state === 'run-in-progress')
      error(`run ${fetched.runId} has not ended: fetch again when it has`);
    return 1;
  }
  const path = indexPath(root, sha);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(fetched.value)}\n`);
  out(`evidence-selector fetch ${sha} run=${fetched.runId} out=${relative(root, path)}`);
  return 0;
}

const USAGE = [
  'usage: evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]',
  '       evidence-selector.mjs fetch --base <commit-ish> [--root <repo>]',
  '       evidence-selector.mjs plan --base <commit-ish> --out <file> [--limit <seconds>] [--ci-source after-push|draft-before-review|none] [--add <test>]... [--root <repo>]',
  '       evidence-selector.mjs ci-targets --base <commit-ish> --out <new .json file> [--root <repo>]',
].join('\n');

async function ciTargetsCommand(argv, { cwd, out, error, ciPlan }) {
  try {
    let values;
    try {
      ({ values } = parseArgs({
        args: argv,
        options: { base: { type: 'string' }, out: { type: 'string' }, root: { type: 'string' } },
      }));
    } catch (caught) {
      throw new InputError(caught.message);
    }
    if (!values.base) throw new InputError('--base is required');
    if (!values.out) throw new InputError('--out is required');
    const path = resolve(cwd, values.out);
    // A list from before would stand for the one a refused plan does not write.
    if (existsSync(path))
      throw new InputError(`--out ${values.out} is there already: name a new file`);
    const root = resolve(cwd, values.root ?? '.');
    const list = await ciTargets(root, { base: values.base, plan: ciPlan });
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, `${JSON.stringify(list, null, 2)}\n`, { flag: 'wx' });
    for (const notice of list.notices) out(`notice ${notice}`);
    out(
      `evidence-selector ci-targets targets=${list.targets.length} base=${list.base} head=${list.head} out=${planPath([root, realpathSync(root)], path)}`,
    );
    return 0;
  } catch (caught) {
    error(caught.message);
    return caught instanceof InputError ? 2 : 1;
  }
}

async function planCommand(argv, { cwd, out, error, ciPlan }) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        base: { type: 'string' },
        out: { type: 'string' },
        limit: { type: 'string' },
        'ci-source': { type: 'string' },
        add: { type: 'string', multiple: true },
        root: { type: 'string' },
      },
    }));
    if (!values.base) throw new InputError('--base is required');
    if (!values.out) throw new InputError('--out is required');
    if (values.limit !== undefined && !/^[1-9]\d{0,4}$/u.test(values.limit))
      throw new InputError('--limit is a whole number of seconds from 1 to 99999');
  } catch (caught) {
    error(caught.message);
    return 2;
  }
  const root = resolve(cwd, values.root ?? '.');
  const path = resolve(cwd, values.out);
  const earlier = existsSync(path);
  try {
    const written = await writeRunPlan(root, {
      base: values.base,
      out: path,
      ...(values.limit === undefined ? {} : { limitSeconds: Number(values.limit) }),
      ...(values['ci-source'] === undefined ? {} : { ciSource: values['ci-source'] }),
      add: values.add ?? [],
      ciPlan,
    });
    const { plan } = written;
    const why = plan.reason ? ` reason=${plan.reason}` : '';
    const time = plan.estimate.known ? `${plan.estimate.parallelSeconds}s` : 'unknown';
    for (const notice of plan.ci?.notices ?? []) out(`notice ${notice}`);
    out(
      `evidence-selector plan mode=${plan.mode}${why} local=${plan.local.length} gaps=${plan.gaps.length} estimate=${time} limit=${plan.limitSeconds}s out=${written.path}`,
    );
    return 0;
  } catch (caught) {
    error(caught.message);
    if (earlier) error(`${values.out} was there before: it is not the plan of this run`);
    return caught instanceof InputError ? 2 : 1;
  }
}

export async function main(
  argv,
  {
    cwd = process.cwd(),
    out = console.log,
    error = console.error,
    fetch = fetchIndex,
    ciPlan = knuCiPlan,
  } = {},
) {
  if (argv[0] === 'ci-targets') return ciTargetsCommand(argv.slice(1), { cwd, out, error, ciPlan });
  if (argv[0] === 'plan') return planCommand(argv.slice(1), { cwd, out, error, ciPlan });
  if (argv[0] === 'fetch') return fetchCommand(argv.slice(1), { cwd, out, error, fetch });
  let values;
  try {
    if (argv[0] !== 'index') throw new InputError(USAGE);
    ({ values } = parseArgs({
      args: argv.slice(1),
      options: {
        base: { type: 'string' },
        root: { type: 'string' },
        concurrency: { type: 'string' },
      },
    }));
    if (!values.base) throw new InputError('--base is required');
    if (values.concurrency !== undefined && !/^[1-9]\d?$/u.test(values.concurrency))
      throw new InputError('--concurrency is 1 to 99');
  } catch (caught) {
    error(caught.message);
    return 2;
  }
  const root = resolve(cwd, values.root ?? '.');
  try {
    const result = await buildIndex({
      root,
      base: values.base,
      concurrency: values.concurrency ? Number(values.concurrency) : PARALLEL,
      log: (line) => error(line),
    });
    out(
      `evidence-selector index ${result.commit} files=${result.files} closed=${result.closed} wallSum=${result.wallSum}s out=${result.path}`,
    );
    return 0;
  } catch (caught) {
    error(caught.message);
    return caught instanceof InputError ? 2 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main(process.argv.slice(2));
