import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

const REPO_ROOT = resolve(import.meta.dirname, '../../../..');

// OSS-RL P7 goal 3 (plan 3.8, RED 6): the selector's choice from a test read index, and the shadow record review-run
// writes beside a round. The module is loaded in each test so a missing module fails each test with its RED name.
async function load() {
  try {
    return await import('../../../agents/common/evidence-selector.mjs');
  } catch {
    return assert.fail('P7 RED 6: scripts/agents/common/evidence-selector.mjs is not there');
  }
}

// R1 changed test (e), R2 a read of a changed path (a), R3 a listing of a directory that gained a path (a), R4 an open
// trace sharing the first two path segments with a change (b). c only lists the changed file and d has a closed trace
// next to the change, so neither is selected.
const INDEX = {
  'scripts/ci/a.test.mjs': {
    reads: { 'scripts/lib/a.mjs': ['read'], 'scripts/lib': ['list'] },
    closed: true,
  },
  'scripts/ci/b.test.mjs': { reads: { 'docs/guide/b.md': ['read'] }, closed: false },
  'scripts/ci/c.test.mjs': { reads: { 'scripts/lib/a.mjs': ['list'] }, closed: true },
  'scripts/ci/d.test.mjs': { reads: { 'docs/guide/x.md': ['read', 'stat'] }, closed: true },
  'scripts/ci/e.test.mjs': { reads: {}, closed: true },
};
const HEAD_TESTS = Object.keys(INDEX);
const CHANGES = [
  { status: 'M', path: 'scripts/lib/a.mjs' },
  { status: 'A', path: 'scripts/lib/new.mjs' },
  { status: 'M', path: 'docs/guide/c.md' },
  { status: 'M', path: 'scripts/ci/e.test.mjs' },
];

test('the selector takes R1 to R4 and names the changed paths no indexed test reads (OSS-RL P7 RED 6)', async () => {
  const { selectTests } = await load();
  assert.deepEqual(selectTests(INDEX, CHANGES, HEAD_TESTS), {
    tests: [
      { test: 'scripts/ci/a.test.mjs', rules: ['R2', 'R3'] },
      { test: 'scripts/ci/b.test.mjs', rules: ['R4'] },
      { test: 'scripts/ci/e.test.mjs', rules: ['R1'] },
    ],
    unread: ['docs/guide/c.md', 'scripts/lib/new.mjs'],
  });
  // A deleted path is a shape change of its directories too; a test the head no longer has is not selected.
  assert.deepEqual(
    selectTests(INDEX, [{ status: 'D', path: 'scripts/lib/old.mjs' }], HEAD_TESTS.slice(1)).tests,
    [],
  );
  assert.deepEqual(
    selectTests(INDEX, [{ status: 'D', path: 'scripts/lib/old.mjs' }], HEAD_TESTS).tests,
    [{ test: 'scripts/ci/a.test.mjs', rules: ['R3'] }],
  );
});

test('the estimate runs the selection four at a time, longest first', async () => {
  const { estimate } = await load();
  const index = Object.fromEntries([50, 40, 30, 20, 10].map((wall, i) => [`t${i}`, { wall }]));
  assert.deepEqual(estimate(index, Object.keys(index)), {
    serialSeconds: 150,
    parallelSeconds: 50,
  });
});

const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { encoding: 'utf8' },
  ).trim();
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
function repo(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  write(root, '.gitignore', '.artifacts/\n');
  write(root, 'lib/a.mjs', 'export const a = 1;\n');
  write(root, 'lib/b.mjs', 'export const b = 1;\n');
  write(root, 't/a.test.mjs', "import '../lib/a.mjs';\n");
  write(root, 't/b.test.mjs', "import '../lib/b.mjs';\n");
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  const base = git(root, 'rev-parse', 'HEAD');
  write(root, 'lib/a.mjs', 'export const a = 2;\n');
  // The round's record log: t/b.test.mjs failed.
  write(
    root,
    '.artifacts/run/runner.log',
    [
      'ℹ tests 2',
      'ℹ pass 1',
      'ℹ fail 1',
      '✖ failing tests:',
      'test at t/b.test.mjs:1:1',
      '✖ b fails (1ms)',
      '  Error: b',
      'exit=1',
    ].join('\n'),
  );
  return { root, base };
}
const EVIDENCE = {
  runner: 'lead-runner',
  records: [{ outputPaths: ['.artifacts/run/runner.log'] }],
};
const writeIndex = (root, path, commit, index) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ schema: 'evidence-selector-index/v1', commit, index }));
};

// OSS-RL P7 review round 1 (m1-F2, m2-F5): a test without a trace may read anything, and a test that did not exit 0 at
// the base may have stopped before its reads; neither counts as fully observed. A root listing is not traced, so a
// path added at the top level stays unread.
test('a test without a trace is selected by any change and one that failed at the base keeps an open trace (OSS-RL P7 review r1)', async () => {
  const { selectTests } = await load();
  const index = {
    't/none.test.mjs': { reads: null, closed: false },
    't/failed.test.mjs': { exit: 1, reads: { 'lib/x/a.mjs': ['read'] }, closed: true },
    't/passed.test.mjs': { exit: 0, reads: { 'lib/x/a.mjs': ['read'] }, closed: true },
  };
  const tests = Object.keys(index);
  assert.deepEqual(selectTests(index, [{ status: 'M', path: 'other/y.mjs' }], tests), {
    tests: [{ test: 't/none.test.mjs', rules: ['R4'] }],
    unread: ['other/y.mjs'],
  });
  assert.deepEqual(selectTests(index, [{ status: 'M', path: 'lib/x/b.mjs' }], tests).tests, [
    { test: 't/failed.test.mjs', rules: ['R4'] },
    { test: 't/none.test.mjs', rules: ['R4'] },
  ]);
  assert.deepEqual(selectTests(index, [], tests), { tests: [], unread: [] });
  assert.deepEqual(
    selectTests(
      { 't/x.test.mjs': { reads: {}, closed: true } },
      [{ status: 'A', path: 'top.mjs' }],
      ['t/x.test.mjs'],
    ),
    {
      tests: [],
      unread: ['top.mjs'],
    },
  );
});

test('without an index of the round base the selection is every test, low confidence and not counted (OSS-RL P7 RED 6)', async (t) => {
  const { shadowRecord, indexPath } = await load();
  const r = repo(t);
  const options = { basis: r.base, reviewIds: ['abcd1234-0123abcd'], round: 1, evidence: EVIDENCE };
  for (const prepare of [
    () => {},
    // An index file at the base path that was made for another commit is stale.
    () => writeIndex(r.root, indexPath(r.root, r.base), 'f'.repeat(40), {}),
  ]) {
    prepare();
    const record = await shadowRecord(r.root, options);
    assert.equal(record.confidence, 'low', JSON.stringify(record.index));
    assert.equal(record.countsForAcceptance, false);
    assert.equal(record.index.matchesBase, false);
    assert.deepEqual(record.selection, { full: true, tests: 2, unread: [] });
    assert.deepEqual(record.missed, []);
    assert.deepEqual(record.failedTests, ['t/b.test.mjs']);
  }
  assert.equal((await shadowRecord(r.root, options)).index.state, 'index-stale');
  // A plan reference names no base commit.
  const planned = await shadowRecord(r.root, { ...options, basis: 'plan:p7/review' });
  assert.equal(planned.index.state, 'base-not-a-commit');
  assert.equal(planned.countsForAcceptance, false);
});

test('with the index of the round base the shadow record selects, estimates and names a missed failed test (OSS-RL P7 RED 6)', async (t) => {
  const { shadowRecord, writeShadowRecord, indexPath, shadowPath } = await load();
  const r = repo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, {
    't/a.test.mjs': { wall: 30, reads: { 'lib/a.mjs': ['read'] }, closed: true },
    't/b.test.mjs': { wall: 20, reads: { 'lib/b.mjs': ['read'] }, closed: true },
  });
  const options = { basis: r.base, reviewIds: ['abcd1234-0123abcd'], round: 2, evidence: EVIDENCE };
  const record = await shadowRecord(r.root, options);
  assert.equal(record.index.matchesBase, true);
  assert.equal(record.countsForAcceptance, true);
  assert.equal(record.confidence, 'high');
  assert.deepEqual(record.selection, {
    full: false,
    tests: 1,
    selected: [{ test: 't/a.test.mjs', rules: ['R2'] }],
    unread: [],
  });
  assert.deepEqual(record.estimate, { serialSeconds: 30, parallelSeconds: 30, known: true });
  assert.equal(record.withinLimit, true);
  assert.equal(record.limitSeconds, 480);
  // The failed test file the selection left out is a miss.
  assert.deepEqual(record.missed, ['t/b.test.mjs']);
  const written = await writeShadowRecord(r.root, options);
  assert.equal(written.path, '.artifacts/tools/evidence-selector/shadow/abcd1234-0123abcd.json');
  assert.equal(join(r.root, written.path), shadowPath(r.root, 'abcd1234-0123abcd'));
  assert.equal(
    JSON.parse(readFileSync(join(r.root, written.path), 'utf8')).schema,
    'evidence-selector-shadow/v1',
  );
});

// OSS-RL P7 review round 1 (m2-F2): misses come from every failed test of an output, not the summary's 50; a failed test
// that names no file is counted, and its round shows no "no miss" (owner decision 1.3).
test('a miss past the summary list counts and a failed test without its file keeps the round out of the count (OSS-RL P7 review r1)', async (t) => {
  const { shadowRecord, failedTestFiles, indexPath } = await load();
  const r = repo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, {
    't/a.test.mjs': { wall: 30, reads: { 'lib/a.mjs': ['read'] }, closed: true },
    't/b.test.mjs': { wall: 20, reads: { 'lib/b.mjs': ['read'] }, closed: true },
  });
  const failing = (file, index) => [
    `test at ${file}:${index + 1}:1`,
    `✖ fails ${index} (1ms)`,
    '  Error: x',
  ];
  const lines = [
    'ℹ tests 51',
    'ℹ pass 0',
    'ℹ fail 51',
    '✖ failing tests:',
    ...Array.from({ length: 50 }, (_, index) => failing('t/a.test.mjs', index)).flat(),
    ...failing('t/b.test.mjs', 50),
  ];
  write(r.root, '.artifacts/run/many.log', lines.join('\n'));
  const evidence = {
    runner: 'lead-runner',
    records: [{ outputPaths: ['.artifacts/run/many.log'] }],
  };
  const options = { basis: r.base, reviewIds: ['abcd1234-0123abcd'], round: 1, evidence };
  const listed = await shadowRecord(r.root, options);
  assert.deepEqual(listed.failedTests, ['t/a.test.mjs', 't/b.test.mjs']);
  assert.deepEqual(listed.missed, ['t/b.test.mjs']);
  assert.equal(listed.failedWithoutFile, 0);
  assert.equal(listed.countsForAcceptance, true);
  // A failed test without a `test at` line, and one whose file is outside the repository, name no file.
  write(
    r.root,
    '.artifacts/run/many.log',
    [
      ...lines,
      '✖ no location (1ms)',
      '  Error: y',
      'test at ../outside.test.mjs:1:1',
      '✖ outside (1ms)',
    ].join('\n'),
  );
  assert.deepEqual(failedTestFiles(r.root, evidence), {
    files: ['t/a.test.mjs', 't/b.test.mjs'],
    withoutFile: 2,
  });
  const unlocated = await shadowRecord(r.root, options);
  assert.equal(unlocated.failedWithoutFile, 2);
  assert.equal(unlocated.countsForAcceptance, false);
  assert.deepEqual(unlocated.missed, ['t/b.test.mjs']);
  // Without an index the count is kept too.
  rmSync(indexPath(r.root, r.base));
  assert.equal((await shadowRecord(r.root, options)).failedWithoutFile, 2);
});

test('index and shadow records stay in the checkout under a KNU_ARTIFACTS_DIR override (OSS-RL P7 RED 6)', async (t) => {
  const { indexPath, shadowPath } = await load();
  const r = repo(t);
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-override-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const environment = { KNU_ARTIFACTS_DIR: outside };
  assert.equal(
    indexPath(r.root, r.base, environment),
    join(r.root, '.artifacts/tools/evidence-selector/index', `${r.base}.json`),
  );
  assert.equal(
    shadowPath(r.root, 'abcd1234-0123abcd', environment),
    join(r.root, '.artifacts/tools/evidence-selector/shadow/abcd1234-0123abcd.json'),
  );
  assert.equal(existsSync(join(outside, 'evidence-selector')), false);
});

test('the index entry of a test is closed only when its trace saw every read', async () => {
  const { indexEntry } = await load();
  const trace = {
    reads: [{ path: 'lib/a.mjs', kinds: ['read'] }],
    unobserved: [],
    nonNodeSpawns: 0,
  };
  const log = 'ℹ tests 3\nℹ pass 3\nℹ fail 0\n';
  assert.deepEqual(indexEntry({ wall: 1.234, exit: 0, trace, log }), {
    wall: 1.23,
    exit: 0,
    reads: { 'lib/a.mjs': ['read'] },
    unobserved: [],
    nonNodeSpawns: 0,
    tests: 3,
    fail: 0,
    closed: true,
  });
  assert.equal(
    indexEntry({ wall: 1, exit: 0, trace: { ...trace, nonNodeSpawns: 1 }, log }).closed,
    false,
  );
  assert.equal(
    indexEntry({ wall: 1, exit: 0, trace: { ...trace, unobserved: ['execSync'] }, log }).closed,
    false,
  );
  assert.equal(indexEntry({ wall: 1, exit: 1, trace: null, log: null }).closed, false);
});

// The index of a base commit: each test file run alone under the read trace in a clone of that commit.
function indexRepo(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-index-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  write(root, '.gitignore', '.artifacts/\n');
  write(root, 'lib/a.mjs', 'export const a = 1;\n');
  write(
    root,
    't/a.test.mjs',
    "import test from 'node:test';\nimport { readFileSync } from 'node:fs';\ntest('a', () => readFileSync(new URL('../lib/a.mjs', import.meta.url)));\n",
  );
  write(
    root,
    't/b.test.mjs',
    "import test from 'node:test';\nimport { execSync } from 'node:child_process';\ntest('b', () => execSync('true'));\n",
  );
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}

test('the index of a base commit records each test file run alone with its reads (OSS-RL P7 RED 6)', async (t) => {
  const { buildIndex, indexPath } = await load();
  const r = indexRepo(t);
  // A later working-tree change is not in the index: it is made from the commit.
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  const built = await buildIndex({ root: r.root, base: 'HEAD', concurrency: 2 });
  assert.deepEqual(
    { path: built.path, commit: built.commit, files: built.files, closed: built.closed },
    {
      path: `.artifacts/tools/evidence-selector/index/${r.base}.json`,
      commit: r.base,
      files: 2,
      closed: 1,
    },
  );
  const value = JSON.parse(readFileSync(indexPath(r.root, r.base), 'utf8'));
  assert.equal(value.schema, 'evidence-selector-index/v1');
  assert.equal(value.commit, r.base);
  const a = value.index['t/a.test.mjs'];
  assert.deepEqual([a.exit, a.tests, a.fail, a.closed], [0, 1, 0, true]);
  assert.deepEqual(a.reads['lib/a.mjs'], ['read']);
  // A test that starts a command the trace cannot follow has an open trace.
  const b = value.index['t/b.test.mjs'];
  assert.deepEqual([b.exit, b.nonNodeSpawns, b.closed], [0, 1, false]);
});

test('the index command takes a base commit and refuses other input (OSS-RL P7 RED 6)', async (t) => {
  const { main } = await load();
  const r = indexRepo(t);
  const run = async (argv) => {
    const out = [];
    const error = [];
    const exit = await main(argv, {
      cwd: r.root,
      out: (line) => out.push(line),
      error: (line) => error.push(line),
    });
    return { exit, out, error };
  };
  for (const argv of [
    [],
    ['other', '--base', 'HEAD'],
    ['index'],
    ['index', '--base', 'HEAD', '--concurrency', '0'],
    ['index', '--base', 'no-such-ref'],
  ])
    assert.equal((await run(argv)).exit, 2, argv.join(' '));
  const ok = await run(['index', '--base', 'HEAD', '--concurrency', '1']);
  assert.equal(ok.exit, 0, ok.error.join('\n'));
  assert.match(
    ok.out[0],
    new RegExp(
      `^evidence-selector index ${r.base} files=2 closed=1 wallSum=[\\d.]+s out=\\.artifacts/tools/evidence-selector/index/${r.base}\\.json$`,
      'u',
    ),
  );
});

// The edges of the selection rules: R2 with a read that is also a listing, R3 for a directory two levels above an added
// path and never for a modified one, R4 only for an open trace sharing both first segments with a change.
test('each selection rule holds at its edge (OSS-RL P7 RED 6)', async () => {
  const { selectTests } = await load();
  const index = {
    't/r2.test.mjs': { reads: { 'lib/deep/x.mjs': ['list', 'read'] }, closed: true },
    't/r3.test.mjs': { reads: { 'lib/deep': ['list'] }, closed: true },
    't/modified.test.mjs': { reads: { 'scripts/agents': ['list'] }, closed: true },
    't/open.test.mjs': { reads: { 'scripts/ci/x.mjs': ['read'] }, closed: false },
  };
  const changes = [
    { status: 'M', path: 'lib/deep/x.mjs' },
    { status: 'A', path: 'lib/deep/sub/new.mjs' },
    { status: 'M', path: 'scripts/agents/y.mjs' },
  ];
  assert.deepEqual(selectTests(index, changes, Object.keys(index)), {
    tests: [
      { test: 't/r2.test.mjs', rules: ['R2'] },
      { test: 't/r3.test.mjs', rules: ['R3'] },
    ],
    unread: ['lib/deep/sub/new.mjs', 'scripts/agents/y.mjs'],
  });
});

test('changes since the base are modified, added or deleted, a rename both (OSS-RL P7 RED 6)', async (t) => {
  const { changesSince } = await load();
  const r = repo(t);
  write(r.root, 'lib/c.mjs', 'export const c = 1;\n');
  write(r.root, 'lib/r.mjs', 'export const r = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'more');
  const base = git(r.root, 'rev-parse', 'HEAD');
  write(r.root, 'lib/a.mjs', 'export const a = 3;\n');
  git(r.root, 'rm', '-q', 'lib/b.mjs');
  rmSync(join(r.root, 'lib/c.mjs'));
  symlinkSync('a.mjs', join(r.root, 'lib/c.mjs'));
  git(r.root, 'mv', 'lib/r.mjs', 'lib/renamed.mjs');
  write(r.root, 'lib/staged.mjs', 'export const s = 1;\n');
  git(r.root, 'add', 'lib/staged.mjs');
  write(r.root, 'lib/untracked.mjs', 'export const u = 1;\n');
  const byPath = (a, b) => (a.path < b.path ? -1 : 1);
  assert.deepEqual(changesSince(r.root, base).sort(byPath), [
    { status: 'M', path: 'lib/a.mjs' },
    { status: 'D', path: 'lib/b.mjs' },
    { status: 'M', path: 'lib/c.mjs' },
    { status: 'D', path: 'lib/r.mjs' },
    { status: 'A', path: 'lib/renamed.mjs' },
    { status: 'A', path: 'lib/staged.mjs' },
    { status: 'A', path: 'lib/untracked.mjs' },
  ]);
});

test('the shadow record keeps its head, the failed tests in and out of the selection and the limit edge (OSS-RL P7 RED 6)', async (t) => {
  const { shadowRecord, indexPath } = await load();
  const r = repo(t);
  // A missing output comes before the round's logs; a Vitest log names a failed test outside the policy tests.
  write(
    r.root,
    '.artifacts/run/vitest.log',
    [' FAIL  src/x.test.ts > x', 'Error: x', ' Tests  1 failed (1)'].join('\n'),
  );
  const evidence = {
    runner: 'lead-runner',
    records: [
      {
        outputPaths: [
          '.artifacts/run/missing.log',
          '.artifacts/run/runner.log',
          '.artifacts/run/vitest.log',
        ],
      },
    ],
  };
  const options = { basis: r.base, reviewIds: ['abcd1234-0123abcd'], round: 1, evidence };
  const head = git(r.root, 'rev-parse', 'HEAD');
  const unindexed = await shadowRecord(r.root, options);
  assert.equal(unindexed.head, head);
  assert.deepEqual(unindexed.failedTests, ['src/x.test.ts', 't/b.test.mjs']);
  assert.deepEqual(unindexed.outsideUniverse, ['src/x.test.ts']);
  // Every test selected: the selection is full and not counted; a failed test the selection holds is no miss; a time
  // of exactly the limit is within it.
  writeIndex(r.root, indexPath(r.root, r.base), r.base, {
    't/a.test.mjs': { wall: 480, reads: { 'lib/a.mjs': ['read'] }, closed: true },
    't/b.test.mjs': { wall: 0, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  });
  const record = await shadowRecord(r.root, options);
  assert.equal(record.head, head);
  assert.equal(record.selection.full, true);
  assert.equal(record.countsForAcceptance, false);
  assert.equal(record.estimate.parallelSeconds, 480);
  assert.equal(record.withinLimit, true);
  assert.deepEqual(record.missed, []);
  assert.deepEqual(record.outsideUniverse, ['src/x.test.ts']);
});

test('an index file of another schema or without an index object is unreadable (OSS-RL P7 RED 6)', async (t) => {
  const { shadowRecord, indexPath } = await load();
  const r = repo(t);
  const path = indexPath(r.root, r.base);
  const options = { basis: r.base, reviewIds: ['abcd1234-0123abcd'], round: 1, evidence: EVIDENCE };
  for (const value of [
    { schema: 'other-index/v1', commit: r.base, index: {} },
    { schema: 'evidence-selector-index/v1', commit: r.base, index: 'x' },
  ]) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
    const record = await shadowRecord(r.root, options);
    assert.equal(record.index.state, 'index-unreadable', JSON.stringify(value));
    assert.equal(record.countsForAcceptance, false);
  }
});

test('a base whose lockfile does not install makes no index (OSS-RL P7 RED 6)', async (t) => {
  const { buildIndex, indexPath } = await load();
  const r = indexRepo(t);
  write(r.root, 'pnpm-lock.yaml', 'not a lockfile: [\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'lockfile');
  const base = git(r.root, 'rev-parse', 'HEAD');
  await assert.rejects(buildIndex({ root: r.root, base: 'HEAD' }), /pnpm install failed/u);
  assert.equal(existsSync(indexPath(r.root, base)), false);
});

// --- OSS-RL P7 ② default switch (plan 3.8 "② 기본값 전환 PR contract", RED R1~R4 and R2b) ---------------------------
// The run plan: the base index's selection split by the time budget into the local list and evidence gap rows.
async function need(name, red) {
  const module = await load();
  assert.equal(typeof module[name], 'function', `P7② ${red}: ${name} is not there`);
  return module;
}

// R1 r1 (changed test, forced), R2 a·b·c, R3 d (lists lib, which gained lib/new.mjs), R4 e (open trace under the
// changed scripts/agents), u unselected. b and e read a setting path (scripts/agents/**), so their risk is 2.
const PLAN_INDEX = {
  't/r1.test.mjs': { wall: 10, reads: {}, closed: true },
  't/a.test.mjs': { wall: 50, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  't/b.test.mjs': { wall: 20, reads: { 'scripts/agents/x.mjs': ['read'] }, closed: true },
  't/c.test.mjs': { wall: 90, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  't/d.test.mjs': { wall: 0.5, reads: { lib: ['list'] }, closed: true },
  't/e.test.mjs': { wall: 100, reads: { 'scripts/agents/other.mjs': ['read'] }, closed: false },
  't/u.test.mjs': { wall: 30, reads: { 'other/z.mjs': ['read'] }, closed: true },
};
const PLAN_CHANGES = [
  { status: 'M', path: 'lib/a.mjs' },
  { status: 'M', path: 'scripts/agents/x.mjs' },
  { status: 'A', path: 'lib/new.mjs' },
  { status: 'M', path: 't/r1.test.mjs' },
];

test('the run plan puts forced tests first, then (risk × relevance) / time, within the 4-lane limit (P7② RED R1)', async () => {
  const { scheduleTests, selectTests } = await need('scheduleTests', 'R1');
  const heads = Object.keys(PLAN_INDEX);
  const { tests: selected } = selectTests(PLAN_INDEX, PLAN_CHANGES, heads);
  const plan = scheduleTests({ index: PLAN_INDEX, selected, forced: [], limitSeconds: 60 });
  // r1 is forced (R1); d 2/1, b (3 × 2)/20, a 3/50, c 3/90, e (1 × 2)/100.
  assert.deepEqual(
    plan.local.map((row) => [row.test, row.relevance, row.risk, row.forced]),
    [
      ['t/r1.test.mjs', 4, 1, true],
      ['t/d.test.mjs', 2, 1, false],
      ['t/b.test.mjs', 3, 2, false],
      ['t/a.test.mjs', 3, 1, false],
    ],
  );
  assert.deepEqual(
    plan.over.map((row) => row.test),
    ['t/c.test.mjs', 't/e.test.mjs'],
  );
  assert.deepEqual(plan.estimate, { serialSeconds: 80.5, parallelSeconds: 50 });
  // A total of exactly the limit is within it; a hair less leaves that test out.
  assert.deepEqual(
    scheduleTests({ index: PLAN_INDEX, selected, forced: [], limitSeconds: 50 }).local.map(
      (row) => row.test,
    ),
    ['t/r1.test.mjs', 't/d.test.mjs', 't/b.test.mjs', 't/a.test.mjs'],
  );
  assert.deepEqual(
    scheduleTests({ index: PLAN_INDEX, selected, forced: [], limitSeconds: 49.9 }).over.map(
      (row) => row.test,
    ),
    ['t/a.test.mjs', 't/c.test.mjs', 't/e.test.mjs'],
  );
  // An --add test runs locally first even when it was not selected; the rest fill what the limit leaves.
  const added = scheduleTests({
    index: PLAN_INDEX,
    selected,
    forced: ['t/u.test.mjs'],
    limitSeconds: 40,
  });
  assert.deepEqual(
    added.local.map((row) => [row.test, row.forced]),
    [
      ['t/r1.test.mjs', true],
      ['t/u.test.mjs', true],
      ['t/d.test.mjs', false],
      ['t/b.test.mjs', false],
    ],
  );
  // Forced tests stay local even past the limit; then nothing else fits.
  const over = scheduleTests({
    index: PLAN_INDEX,
    selected,
    forced: ['t/u.test.mjs'],
    limitSeconds: 20,
  });
  assert.deepEqual(
    over.local.map((row) => row.test),
    ['t/r1.test.mjs', 't/u.test.mjs'],
  );
  assert.deepEqual(
    over.over.map((row) => row.test),
    ['t/d.test.mjs', 't/b.test.mjs', 't/a.test.mjs', 't/c.test.mjs', 't/e.test.mjs'],
  );
});

// A git fixture with the KNU test list and CI classifier modules of its own: a change under apps/web/ turns no CI lane
// on, any other change turns both on; t/ag-*.test.mjs is the agent workflow suite.
function planRepo(t, { classifier = true } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-plan-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  write(root, '.gitignore', '.artifacts/\n');
  write(
    root,
    'scripts/ci/lanes/repo-policy-test-files.mjs',
    [
      "import { readdirSync } from 'node:fs';",
      "import { join } from 'node:path';",
      "export const testSuite = (path) => (path.startsWith('t/ag-') ? 'agent-workflow' : 'repo-policy');",
      "export const discoverScriptTests = (root) => readdirSync(join(root, 't')).filter((name) => name.endsWith('.test.mjs')).sort().map((name) => `t/${name}`);",
      '',
    ].join('\n'),
  );
  if (classifier)
    write(
      root,
      'scripts/ci/lanes/classify-changes.mjs',
      [
        'export function classifyChanges(paths) {',
        "  const on = paths.some((path) => !path.startsWith('apps/web/'));",
        '  return { repoPolicy: on, agentWorkflow: on };',
        '}',
        '',
      ].join('\n'),
    );
  write(root, 'lib/a.mjs', 'export const a = 1;\n');
  write(root, 'apps/web/page.mjs', 'export const page = 1;\n');
  for (const name of ['a', 'b', 'u', 'ag-v']) write(root, `t/${name}.test.mjs`, '\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}
const PLAN_REPO_INDEX = {
  't/a.test.mjs': { wall: 40, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  't/b.test.mjs': { wall: 400, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  't/u.test.mjs': { wall: 30, reads: { 'other/z.mjs': ['read'] }, closed: true },
  't/ag-v.test.mjs': { wall: 30, reads: { 'other/v.mjs': ['read'] }, closed: true },
};

test('the run plan writes the local list, a gap row per selected test past the limit and one row per unselected list (P7② RED R1)', async (t) => {
  const { writeRunPlan, indexPath } = await need('writeRunPlan', 'R1');
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'lib');
  const out = join(r.root, '.artifacts/run/plan.json');
  const written = await writeRunPlan(r.root, { base: r.base, out, limitSeconds: 100 });
  assert.equal(written.path, '.artifacts/run/plan.json');
  const plan = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(plan.schema, 'evidence-selector-run-plan/v1');
  assert.equal(plan.mode, 'select');
  assert.equal(plan.base, r.base);
  assert.equal(plan.limitSeconds, 100);
  assert.equal(plan.ciSource, 'after-push');
  assert.deepEqual(
    plan.local.map((row) => row.test),
    ['t/a.test.mjs'],
  );
  assert.equal(plan.withinLimit, true);
  const list = '.artifacts/run/plan.unselected-ci.txt';
  assert.deepEqual(plan.gaps, [
    {
      check: 't/b.test.mjs',
      reason: 'selected (R2) but past the local limit of 100s (4-lane estimate)',
      receiver: 'ci',
    },
    {
      check: `2 target tests the selector did not select (list ${list})`,
      reason: `no selection rule (R1-R4) took them from the read index of base ${r.base.slice(0, 12)}`,
      receiver: 'ci',
    },
  ]);
  assert.equal(readFileSync(join(r.root, list), 'utf8'), 't/ag-v.test.mjs\nt/u.test.mjs\n');
  // Every gap row is a runner evidence gap: check, reason and receiver.
  for (const gap of plan.gaps) assert.deepEqual(Object.keys(gap), ['check', 'reason', 'receiver']);
});

test('a gap row goes to ci only when the CI result source exists and the suite lane is on (P7② RED R2)', async (t) => {
  const { gapReceiver, runPlan, indexPath } = await need('gapReceiver', 'R2');
  const on = { laneOn: () => true };
  const off = { laneOn: () => false };
  assert.equal(gapReceiver({ ciSource: 'after-push', lanes: on, test: 't/a.test.mjs' }), 'ci');
  assert.equal(
    gapReceiver({ ciSource: 'draft-before-review', lanes: on, test: 't/a.test.mjs' }),
    'ci',
  );
  assert.equal(gapReceiver({ ciSource: 'none', lanes: on, test: 't/a.test.mjs' }), 'post-run');
  assert.equal(
    gapReceiver({ ciSource: 'after-push', lanes: off, test: 't/a.test.mjs' }),
    'post-run',
  );
  assert.equal(
    gapReceiver({ ciSource: 'after-push', lanes: null, test: 't/a.test.mjs' }),
    'post-run',
  );
  const throwing = {
    laneOn: () => {
      throw new Error('x');
    },
  };
  assert.equal(
    gapReceiver({ ciSource: 'after-push', lanes: throwing, test: 't/a.test.mjs' }),
    'post-run',
  );
  // Through the KNU adapter of the fixture: a committed change under apps/web/ only turns no lane on.
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'apps/web/page.mjs', 'export const page = 2;\n');
  git(r.root, 'commit', '-qam', 'web');
  const web = await runPlan(r.root, { base: r.base, out: join(r.root, '.artifacts/p.json') });
  assert.equal(web.plan.lanes.state, 'read');
  assert.deepEqual(
    web.plan.gaps.map((gap) => gap.receiver),
    ['post-run'],
  );
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  const noSource = await runPlan(r.root, {
    base: r.base,
    out: join(r.root, '.artifacts/p.json'),
    limitSeconds: 100,
    ciSource: 'none',
  });
  assert.deepEqual(
    noSource.plan.gaps.map((gap) => gap.receiver),
    ['post-run', 'post-run'],
  );
  // Without the classifier module the adapter cannot say: every row goes to post-run.
  const bare = planRepo(t, { classifier: false });
  writeIndex(bare.root, indexPath(bare.root, bare.base), bare.base, PLAN_REPO_INDEX);
  write(bare.root, 'lib/a.mjs', 'export const a = 2;\n');
  const unread = await runPlan(bare.root, {
    base: bare.base,
    out: join(bare.root, '.artifacts/p.json'),
    limitSeconds: 100,
  });
  assert.equal(unread.plan.lanes.state, 'unreadable');
  assert.deepEqual(
    unread.plan.gaps.map((gap) => gap.receiver),
    ['post-run', 'post-run'],
  );
});

test('the CI lane adapter reads the committed names from the base to HEAD, as the PR CI does (P7② review r1 m1-F4)', async (t) => {
  const { runPlan, indexPath } = await need('runPlan', 'R2');
  // Committed: a product path only. Working tree: a library change and an untracked library file, which the selection
  // reads but the PR CI does not see, so no lane turns on and every row goes to post-run.
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'apps/web/page.mjs', 'export const page = 2;\n');
  git(r.root, 'commit', '-qam', 'web');
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  write(r.root, 'lib/extra.mjs', 'export const extra = 1;\n');
  const local = await runPlan(r.root, {
    base: r.base,
    out: join(r.root, '.artifacts/p.json'),
    limitSeconds: 100,
  });
  assert.deepEqual(
    local.plan.local.map((row) => row.test),
    ['t/a.test.mjs'],
  );
  assert.deepEqual(local.plan.lanes, {
    state: 'read',
    flags: { repoPolicy: false, agentWorkflow: false },
    paths: 1,
  });
  assert.deepEqual(
    local.plan.gaps.map((gap) => gap.receiver),
    ['post-run', 'post-run'],
  );
  // A committed rename is both names, as the CI comparison lists it (--no-renames): moving a library file under apps/web/
  // still names the library path and turns the lanes on.
  const moved = planRepo(t);
  writeIndex(moved.root, indexPath(moved.root, moved.base), moved.base, PLAN_REPO_INDEX);
  git(moved.root, 'mv', 'lib/a.mjs', 'apps/web/a.mjs');
  git(moved.root, 'commit', '-qm', 'move');
  const renamed = await runPlan(moved.root, {
    base: moved.base,
    out: join(moved.root, '.artifacts/p.json'),
    limitSeconds: 100,
  });
  assert.deepEqual(renamed.plan.lanes, {
    state: 'read',
    flags: { repoPolicy: true, agentWorkflow: true },
    paths: 2,
  });
});

// Operator sweep survivors (P7② review r1 notRun): the plan's head, index match and unknown times, the limit edge, the
// limit input and a plan path outside the repository.
test('the run plan records its head, index match and unknown times and holds the limit edge (P7② operator sweep)', async (t) => {
  const { runPlan, writeRunPlan, indexPath } = await need('writeRunPlan', 'R1');
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  write(r.root, 't/n.test.mjs', '\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'lib and a new test');
  const out = join(r.root, '.artifacts/p.json');
  const wide = (await runPlan(r.root, { base: r.base, out, limitSeconds: 1000 })).plan;
  assert.equal(wide.head, git(r.root, 'rev-parse', 'HEAD'));
  assert.equal(wide.index.matchesBase, true);
  assert.equal(wide.estimate.known, true);
  assert.deepEqual(wide.estimate.unknownTimes, ['t/n.test.mjs']);
  assert.deepEqual(
    wide.gaps.filter((gap) => !gap.check.includes('(list ')),
    [],
  );
  // An estimate of exactly the limit is within it: the same local list, still within.
  const edge = (
    await runPlan(r.root, { base: r.base, out, limitSeconds: wide.estimate.parallelSeconds })
  ).plan;
  assert.deepEqual(
    edge.local.map((row) => row.test),
    wide.local.map((row) => row.test),
  );
  assert.equal(edge.estimate.parallelSeconds, edge.limitSeconds);
  assert.equal(edge.withinLimit, true);
  // The library takes only a positive finite limit (the command line takes whole seconds).
  for (const limitSeconds of [0, -1, Number.POSITIVE_INFINITY, Number.NaN])
    await assert.rejects(
      runPlan(r.root, { base: r.base, out, limitSeconds }),
      /--limit is a positive number of seconds/u,
      String(limitSeconds),
    );
  // The default full with the current index knows its estimate; without the index nothing matches and it does not.
  const full = (await runPlan(r.root, { base: r.base, out, defaultMode: 'full' })).plan;
  assert.equal(full.index.matchesBase, true);
  assert.equal(full.estimate.known, true);
  const bare = planRepo(t);
  const missing = (
    await runPlan(bare.root, { base: bare.base, out: join(bare.root, '.artifacts/p.json') })
  ).plan;
  assert.equal(missing.index.matchesBase, false);
  assert.equal(missing.estimate.known, false);
  // A plan written outside the repository is named by its absolute path.
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-out-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const far = await writeRunPlan(r.root, {
    base: r.base,
    out: join(outside, 'plan.json'),
    limitSeconds: 100,
  });
  assert.equal(far.path, join(outside, 'plan.json'));
});

test('the plan command takes the local limit default and names a --limit that is not whole seconds (P7② operator sweep)', async (t) => {
  const { main, indexPath } = await need('writeRunPlan', 'R1');
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  const run = async (extra) => {
    const out = [];
    const error = [];
    const exit = await main(['plan', '--base', r.base, '--out', '.artifacts/p.json', ...extra], {
      cwd: r.root,
      out: (line) => out.push(line),
      error: (line) => error.push(line),
    });
    return { exit, out, error };
  };
  const fallback = await run([]);
  assert.equal(fallback.exit, 0, fallback.error.join('\n'));
  assert.match(fallback.out[0], / limit=480s /u);
  for (const limit of ['0', '1.5', '100000']) {
    const bad = await run(['--limit', limit]);
    assert.equal(bad.exit, 2, limit);
    assert.match(
      bad.error.join('\n'),
      /--limit is a whole number of seconds from 1 to 99999/u,
      limit,
    );
  }
});

test('the KNU CI lane adapter refuses a classifier or test list without its function (P7② operator sweep)', async (t) => {
  const { knuCiLanes } = await need('knuCiLanes', 'R2b');
  const noSuite = planRepo(t);
  write(
    noSuite.root,
    'scripts/ci/lanes/repo-policy-test-files.mjs',
    'export const discoverScriptTests = () => [];\n',
  );
  await assert.rejects(knuCiLanes(noSuite.root, ['lib/a.mjs']), /testSuite is not a function/u);
  const noClassifier = planRepo(t);
  write(noClassifier.root, 'scripts/ci/lanes/classify-changes.mjs', 'export const other = 1;\n');
  await assert.rejects(
    knuCiLanes(noClassifier.root, ['lib/a.mjs']),
    /classifyChanges or .* testSuite is not a function/u,
  );
});

test('unselected tests are listed by receiver when only one suite lane is on (P7② RED R2)', async (t) => {
  const { runPlan, indexPath } = await need('runPlan', 'R2');
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  const lanes = async () => ({ laneOn: (test) => test.startsWith('t/ag-') });
  const { plan, lists } = await runPlan(r.root, {
    base: r.base,
    out: join(r.root, '.artifacts/p.json'),
    limitSeconds: 100,
    lanes,
  });
  assert.deepEqual(
    plan.gaps.map((gap) => [gap.check, gap.receiver]),
    [
      ['t/b.test.mjs', 'post-run'],
      ['1 target tests the selector did not select (list .artifacts/p.unselected-ci.txt)', 'ci'],
      [
        '1 target tests the selector did not select (list .artifacts/p.unselected-post-run.txt)',
        'post-run',
      ],
    ],
  );
  assert.deepEqual(lists, {
    '.artifacts/p.unselected-ci.txt': ['t/ag-v.test.mjs'],
    '.artifacts/p.unselected-post-run.txt': ['t/u.test.mjs'],
  });
});

test('the KNU CI lane adapter reads the real classifier and test list (P7② RED R2b)', async (t) => {
  const { knuCiLanes } = await need('knuCiLanes', 'R2b');
  // The classifier answers from the CI's Nx task selection, so it needs the installed workspace. The CI agent workflow row
  // installs nothing: there the adapter refuses, and the selector reads a refusal as an unreadable adapter (every gap row
  // post-run). The real flags of real paths are also checked in the installed CI row by classify-changes.test.mjs
  // (Owner S6PR-Q18).
  if (!existsSync(join(REPO_ROOT, 'node_modules', '.bin', 'nx'))) {
    t.diagnostic('Nx is not installed: the adapter refusal is checked instead of the real flags');
    await assert.rejects(
      knuCiLanes(REPO_ROOT, ['scripts/agents/common/evidence-selector.mjs']),
      /classifyChanges needs the installed workspace/u,
    );
    return;
  }
  // The base probe (readiness remeasure/classify-5045b5f3.log): a product-only diff turns both lanes off. The CI graph
  // (repository structure S6, Owner S6PR-Q17) runs the repository policy suite in one task per policy directory and turns
  // a lane on only when every task of its suite is selected: a diff of this PR's shape selects the agent workflow target and
  // some policy tasks (agent lane on, policy lane off), and a diff of the CI's own classifier module selects every task.
  // The product paths are untracked samples: a tracked product file this suite names would be an agent test product input
  // (target-inputs.test.mjs).
  for (const path of [
    'apps/web/src/app/p7-sample/page.tsx',
    'apps/api/src/p7-sample.ts',
    'packages/shared/src/p7-sample.ts',
  ]) {
    const lanes = await knuCiLanes(REPO_ROOT, [path]);
    assert.deepEqual(lanes.flags, { repoPolicy: false, agentWorkflow: false }, path);
    assert.equal(lanes.laneOn('scripts/ci/agents/common/evidence-selector.test.mjs'), false, path);
  }
  for (const path of [
    'scripts/agents/common/evidence-selector.mjs',
    '.claude/skills/knu-review/SKILL.md',
    'docs/development/agent-workflows/qa.md',
  ]) {
    const lanes = await knuCiLanes(REPO_ROOT, [path]);
    assert.deepEqual(lanes.flags, { repoPolicy: false, agentWorkflow: true }, path);
    assert.equal(lanes.laneOn('scripts/ci/agents/common/evidence-selector.test.mjs'), true, path);
    assert.equal(
      lanes.laneOn('scripts/ci/contracts/github-collaboration-contract.test.mjs'),
      false,
    );
  }
  {
    const lanes = await knuCiLanes(REPO_ROOT, ['scripts/ci/lanes/classify-changes.mjs']);
    assert.deepEqual(lanes.flags, { repoPolicy: true, agentWorkflow: true });
    assert.equal(lanes.laneOn('scripts/ci/contracts/github-collaboration-contract.test.mjs'), true);
  }
  const lanes = await knuCiLanes(REPO_ROOT, ['scripts/agents/common/evidence-selector.mjs']);
  assert.deepEqual(
    [
      'scripts/ci/agents/common/evidence-selector.test.mjs',
      'scripts/ci/agents/common/agent-guidance-boundary.test.mjs',
      'scripts/ci/contracts/github-collaboration-contract.test.mjs',
    ].map((test) => lanes.suiteOf(test)),
    ['agent-workflow', 'repo-policy', 'repo-policy'],
  );
});

test('without the base index, or with the default full, the run plan is every test with no limit and no gap (P7② RED R3)', async (t) => {
  const module = await need('runPlan', 'R3');
  const { runPlan, indexPath } = module;
  assert.equal(module.SELECTION_DEFAULT, 'select', 'P7② R3: the KNU default is select');
  const r = planRepo(t);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  const out = join(r.root, '.artifacts/p.json');
  const all = ['t/a.test.mjs', 't/ag-v.test.mjs', 't/b.test.mjs', 't/u.test.mjs'];
  const missing = await runPlan(r.root, { base: r.base, out, limitSeconds: 100 });
  assert.equal(missing.plan.mode, 'full');
  assert.equal(missing.plan.reason, 'index-missing');
  assert.deepEqual(
    missing.plan.local.map((row) => row.test),
    all,
  );
  assert.deepEqual(missing.plan.gaps, []);
  assert.equal(missing.plan.withinLimit, null);
  writeIndex(r.root, indexPath(r.root, r.base), 'f'.repeat(40), PLAN_REPO_INDEX);
  assert.equal((await runPlan(r.root, { base: r.base, out })).plan.reason, 'index-stale');
  // The default full: the index is current and the whole estimate (400s) is past the limit, still no gap row.
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  const reverted = await runPlan(r.root, {
    base: r.base,
    out,
    limitSeconds: 100,
    defaultMode: 'full',
  });
  assert.equal(reverted.plan.mode, 'full');
  assert.equal(reverted.plan.reason, 'default-full');
  assert.deepEqual(
    reverted.plan.local.map((row) => row.test),
    all,
  );
  assert.deepEqual(reverted.plan.gaps, []);
  assert.equal(reverted.plan.withinLimit, null);
  assert.equal(reverted.plan.estimate.parallelSeconds, 400);
});

// R4: a round whose failures the outputs do not show with their files counts as no "no miss" (u3·u1·u5), and a
// file-known failed test the selection left out stays a miss.
const UNKNOWN_FAILED = ['ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL some/pkg', 'exit=1'].join('\n');
const VITEST_FILTERED = [
  '     × rolls the change back when the audit row cannot be written 147ms',
  ' Test Files  1 failed (1)',
  '      Tests  1 failed | 12 passed (13)',
  'exit=1',
].join('\n');
const NODE_AND_VITEST = [
  'ℹ tests 38',
  'ℹ pass 38',
  'ℹ fail 0',
  ' Test Files  1 passed (1)',
  '      Tests  11 passed (11)',
  'exit=0',
].join('\n');

test('a failing record of unknown format, a short failure list or two formats in one output keep the round out of the count (P7② RED R4)', async (t) => {
  const { shadowRecord, indexPath } = await load();
  const r = repo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, {
    't/a.test.mjs': { wall: 30, reads: { 'lib/a.mjs': ['read'] }, closed: true },
    't/b.test.mjs': { wall: 20, reads: { 'lib/b.mjs': ['read'] }, closed: true },
  });
  write(r.root, '.artifacts/run/unknown.log', UNKNOWN_FAILED);
  write(r.root, '.artifacts/run/vitest-filtered.log', VITEST_FILTERED);
  write(r.root, '.artifacts/run/mixed.log', NODE_AND_VITEST);
  write(r.root, '.artifacts/run/clean.log', 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nexit=0\n');
  const round = (records) => ({
    basis: r.base,
    reviewIds: ['abcd1234-0123abcd'],
    round: 1,
    evidence: { runner: 'lead-runner', records },
  });
  const clean = await shadowRecord(
    r.root,
    round([{ exit: 0, outputPaths: ['.artifacts/run/clean.log'] }]),
  );
  assert.equal(clean.countsForAcceptance, true, 'a clean round counts');
  for (const [name, records] of [
    ['(가) unknown format', [{ exit: 1, outputPaths: ['.artifacts/run/unknown.log'] }]],
    [
      '(나) fail count over listed',
      [{ exit: 1, outputPaths: ['.artifacts/run/vitest-filtered.log'] }],
    ],
    ['(다) node test and Vitest', [{ exit: 0, outputPaths: ['.artifacts/run/mixed.log'] }]],
  ]) {
    const hidden = await shadowRecord(r.root, round(records));
    assert.equal(hidden.countsForAcceptance, false, `P7② R4 ${name}: not counted`);
    assert.ok(hidden.failedWithoutFile >= 1, `P7② R4 ${name}: ${hidden.failedWithoutFile}`);
    assert.deepEqual(hidden.missed, [], name);
    // The same round with a file-known failure the selection left out (runner.log: t/b.test.mjs) keeps that miss.
    const withMiss = await shadowRecord(
      r.root,
      round([...records, { exit: 1, outputPaths: ['.artifacts/run/runner.log'] }]),
    );
    assert.deepEqual(withMiss.missed, ['t/b.test.mjs'], `P7② R4 ${name}: miss kept`);
    assert.equal(withMiss.countsForAcceptance, false, name);
  }
  // A failing record with a node test output beside an unknown one is read: not (가).
  const known = await shadowRecord(
    r.root,
    round([{ exit: 1, outputPaths: ['.artifacts/run/unknown.log', '.artifacts/run/runner.log'] }]),
  );
  assert.equal(known.failedWithoutFile, 0);
  assert.deepEqual(known.missed, ['t/b.test.mjs']);
  // An unknown output of a record that exited 0 hides no failure.
  const passed = await shadowRecord(
    r.root,
    round([{ exit: 0, outputPaths: ['.artifacts/run/unknown.log'] }]),
  );
  assert.equal(passed.countsForAcceptance, true);
});

test('the plan command writes the plan and refuses other input (P7② RED R1)', async (t) => {
  const { main, indexPath } = await need('writeRunPlan', 'R1');
  const r = planRepo(t);
  writeIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  const run = async (argv) => {
    const out = [];
    const error = [];
    const exit = await main(argv, {
      cwd: r.root,
      out: (line) => out.push(line),
      error: (line) => error.push(line),
    });
    return { exit, out, error };
  };
  for (const argv of [
    ['plan', '--out', '.artifacts/p.json'],
    ['plan', '--base', r.base],
    ['plan', '--base', 'no-such-ref', '--out', '.artifacts/p.json'],
    ['plan', '--base', r.base, '--out', '.artifacts/p.json', '--limit', '0'],
    ['plan', '--base', r.base, '--out', '.artifacts/p.json', '--ci-source', 'later'],
    ['plan', '--base', r.base, '--out', '.artifacts/p.json', '--add', 't/missing.test.mjs'],
  ])
    assert.equal((await run(argv)).exit, 2, argv.join(' '));
  const ok = await run([
    'plan',
    '--base',
    r.base,
    '--out',
    '.artifacts/p.json',
    '--limit',
    '100',
    '--add',
    't/u.test.mjs',
  ]);
  assert.equal(ok.exit, 0, ok.error.join('\n'));
  assert.equal(
    ok.out[0],
    'evidence-selector plan mode=select local=2 gaps=2 estimate=40s limit=100s out=.artifacts/p.json',
  );
  const plan = JSON.parse(readFileSync(join(r.root, '.artifacts/p.json'), 'utf8'));
  assert.deepEqual(
    plan.local.map((row) => [row.test, row.forced]),
    [
      ['t/u.test.mjs', true],
      ['t/a.test.mjs', false],
    ],
  );
});
