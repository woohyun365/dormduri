// Evidence selector (OSS-RL P7, KNU adapter, shadow mode): which policy test files a change needs, from a read index
// of the base commit. Each test file was run alone under runner-read-trace in an independent clone of the base commit
// (`index`); a test is selected when it is a changed test (R1), its index reads a changed path (R2), it lists a
// directory that gained or lost a path (R3), or its trace is not closed (or the test did not exit 0 at the base) and a
// changed path shares the first two path segments of one of its reads, or it has no trace at all and any path changed
// (R4). The trace does not record the repository root, so a listing of the root selects nothing; a path added at the
// top level stays a gap candidate. Changed paths no indexed test reads are gap candidates. Without an index of the
// round's base commit the selection is every test (low confidence). In the shadow period review-run only records the
// selection beside the round (`shadow/<reviewId>.json`): it is no reviewer input, decides nothing and the runner scope
// stays as it is (advisory-policy). Index and shadow records live in the checkout under `.artifacts/tools/evidence-selector/`.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md
//
// Usage: node scripts/agents/common/evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]
// Builds `.artifacts/tools/evidence-selector/index/<sha>.json` in a clone under the system temporary directory and removes
// the clone. Exit 0 = index written, 1 = install or test discovery failed, 2 = input error.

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
// The local runner limit the shadow record compares the selection with (plugin default and KNU value, 8 minutes).
export const LOCAL_LIMIT_SECONDS = 480;
export const PARALLEL = 4;
const TEST_TIMEOUT_SECONDS = 1200;
const INSTALL_TIMEOUT_SECONDS = 900;
const TRACE_TOOL = join(dirname(fileURLToPath(import.meta.url)), 'runner-read-trace.mjs');
// The KNU binding's policy test files; another repository without it falls back to tracked *.test.mjs files.
const KNU_TEST_LIST = 'scripts/ci/lanes/repo-policy-test-files.mjs';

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

// The failed test files of the round's record outputs (node --test and Vitest results), from every failed test of each
// output, not the summary's shortened list. A failed test whose file the output does not name inside the repository is
// counted in withoutFile: the selection cannot be checked against it.
export function failedTestFiles(root, evidence) {
  const files = new Set();
  let withoutFile = 0;
  for (const record of evidence?.records ?? [])
    for (const path of record.outputPaths ?? []) {
      let content;
      try {
        content = readFileSync(join(root, path), 'utf8');
      } catch {
        continue;
      }
      for (const failed of logResults(content, { failedLimit: Infinity }).failed ?? []) {
        const file = repositoryPath(root, failed.file);
        if (file) files.add(file);
        else withoutFile += 1;
      }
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

export async function main(
  argv,
  { cwd = process.cwd(), out = console.log, error = console.error } = {},
) {
  let values;
  try {
    if (argv[0] !== 'index')
      throw new InputError(
        'usage: evidence-selector.mjs index --base <commit-ish> [--root <repo>] [--concurrency <n>]',
      );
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
