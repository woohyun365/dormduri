// Evidence selector (OSS-RL P7, KNU adapter): which policy test files a change needs, from a read index of the base
// commit. Each test file was run alone under runner-read-trace in an independent clone of the base commit (`index`); a
// test is selected when it is a changed test (R1), its index reads a changed path (R2), it lists a directory that gained
// or lost a path (R3), or its trace is not closed (or the test did not exit 0 at the base) and a changed path shares the
// first two path segments of one of its reads, or it has no trace at all and any path changed (R4). The trace does not
// record the repository root, so a listing of the root selects nothing; a path added at the top level stays a gap
// candidate. Changed paths no indexed test reads are gap candidates. Without an index of the round's base commit the
// selection is every test (low confidence).
// The run plan (`plan`) is what the review runner runs of the selector's target tests: the forced tests (changed tests
// and --add) first, then the selection by (risk × relevance) / max(recorded time, 1s), as many as the four-lane estimate
// keeps within the local limit; every selected test past the limit and every unselected list becomes an evidence gap row
// of the runner evidence (`gaps[]`) with the receiver that checks it before merge (`ci` when the PR's CI runs that test's
// lane, else `post-run`). Without the base index, or with the default `full`, the plan is every target test with no limit
// and no gap. Choosing tests is an optimization over an open observation space (advisory-policy): the receivers' check
// before merge, not the choice, keeps the result right. review-run still records the selection beside each round
// (`shadow/<reviewId>.json`), which is no reviewer input and decides nothing. Index, shadow records and plans of the
// checkout live under `.artifacts/tools/evidence-selector/` (plans at the runner's --out).
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]
// Builds `.artifacts/tools/evidence-selector/index/<sha>.json` in a clone under the system temporary directory and removes
// the clone. Exit 0 = index written, 1 = install or test discovery failed, 2 = input error.
//        node scripts/agents/common/evidence-selector.mjs plan --base <commit-ish> --out <file> [--limit <seconds>]
//          [--ci-source after-push|draft-before-review|none] [--add <test>]... [--root <repo>]
// Writes the run plan to --out and each unselected list beside it (`<out stem>.unselected-<receiver>.txt`). Exit 0 =
// plan written, 1 = the plan could not be made, 2 = input error.

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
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

export const INDEX_SCHEMA = 'evidence-selector-index/v1';
export const SHADOW_SCHEMA = 'evidence-selector-shadow/v1';
export const RUN_PLAN_SCHEMA = 'evidence-selector-run-plan/v1';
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
const KNU_SUITE_LANES = { 'repo-policy': 'repoPolicy', 'agent-workflow': 'agentWorkflow' };

class InputError extends Error {}

const git = (root, args) =>
  spawnSync('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 60000,
  });

// The `evidence-selector` tool kind is not overridable: KNU_ARTIFACTS_DIR leaves both in the checkout, where review-run
// reads the index of the checkout's base.
export const indexPath = (root, sha, environment = process.env) =>
  resolveArtifactPath(root, ['evidence-selector', 'index', `${sha}.json`], environment);
export const shadowPath = (root, reviewId, environment = process.env) =>
  resolveArtifactPath(root, ['evidence-selector', 'shadow', `${reviewId}.json`], environment);

// The paths changed from the base commit to the working tree: modified (M), added (A, untracked included) and deleted
// (D); a rename is a deletion and an addition.
export function changesSince(root, base) {
  const diff = git(root, ['diff', '--name-status', '-M', base, '--']);
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  const changes = [];
  for (const line of diff.stdout.split('\n').filter(Boolean)) {
    const [status, ...paths] = line.split('\t');
    if (status.startsWith('R'))
      changes.push({ status: 'D', path: paths[0] }, { status: 'A', path: paths[1] });
    else
      changes.push({
        status: status[0] === 'A' || status[0] === 'D' ? status[0] : 'M',
        path: paths[0],
      });
  }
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
    base,
    'HEAD',
    '--',
  ]);
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  return diff.stdout.split('\n').filter(Boolean);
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
const prefix = (path) => path.split('/').slice(0, 2).join('/');

// The selection: each selected test file with its rules, and the changed paths no indexed test reads (test files
// aside). The index entry of a test is { reads: { <path>: [kinds] }, closed }.
export function selectTests(index, changes, headTests) {
  const selected = new Map();
  const add = (test, rule) => {
    if (!selected.has(test)) selected.set(test, new Set());
    selected.get(test).add(rule);
  };
  const changed = new Set(changes.map((change) => change.path));
  const shape = new Set(
    changes
      .filter((change) => change.status === 'A' || change.status === 'D')
      .flatMap((change) => ancestors(change.path)),
  );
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
      if (changed.has(path) && kinds.some((kind) => kind !== 'list')) {
        add(test, 'R2');
        read.add(path);
      }
      if (kinds.includes('list') && shape.has(path)) add(test, 'R3');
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
    return { state: 'index-current', path, commit: value.commit, index: value.index };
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
  const selection = selectTests(known.index, changes, headTests);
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
// off here (post-run): the safe side.
export async function knuCiLanes(root, paths) {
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
  return {
    adapter: 'knu',
    flags,
    suiteOf,
    laneOn: (test) => flags[KNU_SUITE_LANES[suiteOf(test)]] === true,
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

// The run plan of a review round: the base index's selection split into the local list and gap rows, or every target
// test (`mode: full`) without the base index or with the default full. Returns the plan and the unselected lists
// ({ <path>: [tests] }) the gap rows name; writeRunPlan writes them.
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
  const sha = basisCommit(root, base);
  if (sha === null) throw new InputError(`--base ${base} names no commit`);
  const headTests = await testFiles(root);
  const heads = new Set(headTests);
  for (const test of add)
    if (!heads.has(test))
      throw new InputError(`--add ${test} is not a target test of the selector`);
  const known = readIndex(root, sha);
  const stem = planPath(roots, out).replace(/\.json$/u, '');
  const plan = {
    schema: RUN_PLAN_SCHEMA,
    base: sha,
    head: git(root, ['rev-parse', 'HEAD']).stdout.trim() || null,
    defaultMode,
    index: {
      path: relative(root, known.path),
      state: known.state,
      ...(known.commit ? { commit: known.commit } : {}),
      matchesBase: known.state === 'index-current',
    },
    universe: headTests.length,
    limitSeconds,
    ciSource,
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
        unread: [],
      },
      lists: {},
    };
  }
  const changes = changesSince(root, sha);
  const selection = selectTests(known.index, changes, headTests);
  const scheduled = scheduleTests({
    index: known.index,
    selected: selection.tests,
    forced: add,
    limitSeconds,
  });
  let adapter = null;
  let laneState;
  try {
    const lanePaths = committedPaths(root, sha);
    adapter = await lanes(root, lanePaths);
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
  const lists = {};
  for (const receiver of RECEIVER_ORDER) {
    const tests = headTests.filter((test) => !chosen.has(test) && receiverOf(test) === receiver);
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
      lanes: laneState,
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
        Object.entries(lists).map(([path, tests]) => [path, tests.length]),
      ),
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
    entry.unobserved = trace.unobserved ?? [];
    entry.nonNodeSpawns = trace.nonNodeSpawns ?? 0;
  } else entry.reads = null;
  const results = log === null ? { format: 'unknown' } : logResults(log);
  entry.tests = results.tests ?? null;
  entry.fail = results.fail ?? null;
  entry.closed = entry.reads !== null && !entry.unobserved.length && entry.nonNodeSpawns === 0;
  return entry;
}

// Each test runs on its own, as the top-level run it is in the runner, even when the index is built under a test
// runner (whose context would make the child report to it).
const testEnvironment = () => {
  const environment = { ...process.env };
  delete environment.NODE_TEST_CONTEXT;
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
    mkdirSync(join(raw, 'trace'), { recursive: true });
    mkdirSync(join(raw, 'log'), { recursive: true });
    const header = `evidence-selector index ${sha} sha256:${createHash('sha256').update(sha).digest('hex')}`;
    const entries = await pool(tests, concurrency, (file) => runTraced(clone, raw, header, file));
    const index = Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
    const value = {
      schema: INDEX_SCHEMA,
      commit: sha,
      generatedAt: new Date().toISOString(),
      parallel: concurrency,
      files: tests.length,
      closed: Object.values(index).filter((entry) => entry.closed).length,
      wallSum:
        Math.round(Object.values(index).reduce((sum, entry) => sum + entry.wall, 0) * 10) / 10,
      index,
    };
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

const USAGE = [
  'usage: evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]',
  '       evidence-selector.mjs plan --base <commit-ish> --out <file> [--limit <seconds>] [--ci-source after-push|draft-before-review|none] [--add <test>]... [--root <repo>]',
].join('\n');

async function planCommand(argv, { cwd, out, error }) {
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
  try {
    const written = await writeRunPlan(root, {
      base: values.base,
      out: resolve(cwd, values.out),
      ...(values.limit === undefined ? {} : { limitSeconds: Number(values.limit) }),
      ...(values['ci-source'] === undefined ? {} : { ciSource: values['ci-source'] }),
      add: values.add ?? [],
    });
    const { plan } = written;
    out(
      `evidence-selector plan mode=${plan.mode} local=${plan.local.length} gaps=${plan.gaps.length} estimate=${plan.estimate.parallelSeconds}s limit=${plan.limitSeconds}s out=${written.path}`,
    );
    return 0;
  } catch (caught) {
    error(caught.message);
    return caught instanceof InputError ? 2 : 1;
  }
}

export async function main(
  argv,
  { cwd = process.cwd(), out = console.log, error = console.error } = {},
) {
  if (argv[0] === 'plan') return planCommand(argv.slice(1), { cwd, out, error });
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
