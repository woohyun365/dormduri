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
import { dirname, join } from 'node:path';
import test from 'node:test';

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
