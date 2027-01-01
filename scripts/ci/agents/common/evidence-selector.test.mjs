import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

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
// A base index file. The run plan reads only the index the dev push CI run built (`source.kind: 'ci'`, as `fetch` writes
// it), so a fixture base index is that one unless a test passes another source.
const writeIndex = (root, path, commit, index, source = { kind: 'ci', runId: '1' }) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({ schema: 'evidence-selector-index/v1', commit, source, index }),
  );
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

// KNU-CFG 목표 8 (S199): node --test counts a test whose subtest failed and lists only the subtest, so a failed nested
// subtest names its file and leaves one failure without a file: that round shows no "no miss" (the safe side).
test('a failed nested subtest of a node spec log names its file and counts a failure without a file (KNU-CFG 목표 8)', async (t) => {
  const { failedTestFiles } = await load();
  const r = repo(t);
  // The spec reporter output of one test() whose second subtest fails, beside a passing test.
  const log = [
    '▶ outer',
    '  ✔ inner passes (0.247208ms)',
    '  ✖ inner fails (0.411083ms)',
    '✖ outer (1.072875ms)',
    '✔ sibling passes (0.349875ms)',
    'ℹ tests 4',
    'ℹ suites 0',
    'ℹ pass 2',
    'ℹ fail 2',
    'ℹ cancelled 0',
    'ℹ skipped 0',
    'ℹ todo 0',
    'ℹ duration_ms 39.73775',
    '',
    '✖ failing tests:',
    '',
    'test at t/nested.test.mjs:5:11',
    '✖ inner fails (0.411083ms)',
    '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
    '  ',
    '  1 !== 2',
    '  ',
    `      at TestContext.<anonymous> (file://${r.root}/t/nested.test.mjs:5:44)`,
    '      at Test.runInAsyncScope (node:async_hooks:226:14)',
    `      at TestContext.<anonymous> (file://${r.root}/t/nested.test.mjs:5:11)`,
    '      at async startSubtestAfterBootstrap (node:internal/test_runner/harness:387:3) {',
    "    code: 'ERR_ASSERTION',",
    '  }',
  ];
  write(r.root, '.artifacts/run/nested.log', `${log.join('\n')}\n`);
  const evidence = {
    runner: 'lead-runner',
    records: [{ exit: 1, outputPaths: ['.artifacts/run/nested.log'] }],
  };
  const { files, withoutFile } = failedTestFiles(r.root, evidence);
  assert.deepEqual(files, ['t/nested.test.mjs']);
  assert.ok(withoutFile >= 1, `withoutFile ${withoutFile}`);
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
    closedSpawns: 2,
  };
  const log = 'ℹ tests 3\nℹ pass 3\nℹ fail 0\n';
  // Spawns the trace shows read nothing in the repository (closedSpawns, OSS-RL P7 ③a) keep the entry closed.
  assert.deepEqual(indexEntry({ wall: 1.234, exit: 0, trace, log }), {
    wall: 1.23,
    exit: 0,
    reads: { 'lib/a.mjs': ['read'] },
    unobserved: [],
    nonNodeSpawns: 0,
    closedSpawns: 2,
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
  // The CI's index (P7③a): t/ag-v has no exit, so the CI selection runs it and its row goes to ci.
  writeCiIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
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
  // The classifier answers from the CI's Nx task selection, so it needs the installed workspace. The pull request run of the
  // CI agent workflow row installs nothing: there the adapter refuses, and the selector reads a refusal as an unreadable adapter (every gap row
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
  // A document under docs/** selects every policy task (each policy directory's target reads docs/**) since the infra and
  // observability script tests moved from the policy suite to the infra component targets, so its policy lane is on too.
  for (const [path, repoPolicy] of [
    ['scripts/agents/common/evidence-selector.mjs', false],
    ['.claude/skills/knu-review/SKILL.md', false],
    ['docs/development/agent-workflows/qa.md', true],
  ]) {
    const lanes = await knuCiLanes(REPO_ROOT, [path]);
    assert.deepEqual(lanes.flags, { repoPolicy, agentWorkflow: true }, path);
    assert.equal(lanes.laneOn('scripts/ci/agents/common/evidence-selector.test.mjs'), true, path);
    assert.equal(
      lanes.laneOn('scripts/ci/contracts/github-collaboration-contract.test.mjs'),
      repoPolicy,
      path,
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

// OSS-RL P12 R12-2: the CI target list of a change (`ci-targets`), which the `targets` of a ci gaps row are checked
// against. The CI's plan function is given, so these cases need no installed workspace.
const CI_ROWS = [
  { id: 'web', tasks: ['web:ci:test', 'web:ci:check'] },
  { id: 'web-2', tasks: ['web:ci:test', 'api:ci:check'] },
];
async function ciTargets(r, base, { answer = {}, out = '.artifacts/ci/targets.json', argv } = {}) {
  const { main } = await load();
  const asked = [];
  const lines = [];
  const print = (line) => lines.push(line);
  const exit = await main(['ci-targets', ...(argv ?? ['--base', base, '--out', out])], {
    cwd: r.root,
    out: print,
    error: print,
    ciPlan: async (root, options) => {
      asked.push({ root, ...options });
      return { mode: 'pr', rows: CI_ROWS, failOpen: null, uncovered: [], ...answer };
    },
  });
  const path = join(r.root, out);
  const list = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  return { exit, text: lines.join('\n'), list, asked };
}

test('ci-targets writes the targets the CI plan has for the committed change (OSS-RL P12 R12-2)', async (t) => {
  const r = planRepo(t);
  git(r.root, 'mv', 'lib/a.mjs', 'lib/moved.mjs');
  write(r.root, 'docs/한글.md', '글\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'change');
  const head = git(r.root, 'rev-parse', 'HEAD');
  const result = await ciTargets(r, r.base);
  assert.equal(result.exit, 0, `R12-2: ${result.text}`);
  assert.deepEqual(result.asked, [
    {
      root: r.root,
      comparison: { base: r.base, head },
      changedPaths: ['docs/한글.md', 'lib/a.mjs', 'lib/moved.mjs'],
    },
  ]);
  assert.deepEqual(result.list, {
    schema: 'evidence-selector-ci-targets/v1',
    base: r.base,
    requestedBase: r.base,
    head,
    failOpen: null,
    notices: [],
    targets: ['api:ci:check', 'web:ci:check', 'web:ci:test'],
  });
  assert.match(
    result.text,
    /^evidence-selector ci-targets targets=3 .* out=\.artifacts\/ci\/targets\.json$/u,
  );
  // An uncommitted change is not in the CI's comparison.
  write(r.root, 'lib/b.mjs', 'export const b = 1;\n');
  write(r.root, 'apps/web/page.mjs', 'export const page = 2;\n');
  const dirty = await ciTargets(r, r.base, { out: '.artifacts/ci/dirty.json' });
  assert.equal(dirty.exit, 0, dirty.text);
  assert.deepEqual(dirty.asked, result.asked);
  assert.equal(dirty.list.notices.length, 1);
  assert.match(dirty.list.notices[0], /^uncommitted-changes: 2 /u);
  assert.match(dirty.text, /^notice uncommitted-changes: 2 /mu);
});

test('ci-targets starts at the merge-base of the base and HEAD (OSS-RL P12 R12-2)', async (t) => {
  const r = planRepo(t);
  const branch = git(r.root, 'rev-parse', '--abbrev-ref', 'HEAD');
  git(r.root, 'checkout', '-qb', 'ahead');
  write(r.root, 'only/ahead.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'ahead');
  git(r.root, 'checkout', '-q', branch);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'branch');
  const { exit, text, asked, list } = await ciTargets(r, 'ahead');
  assert.equal(exit, 0, `R12-2: ${text}`);
  assert.equal(asked[0].comparison.base, r.base, 'R12-2: the fork point');
  assert.deepEqual(asked[0].changedPaths, ['lib/a.mjs'], 'R12-2: no path of the base branch only');
  assert.equal(list.base, r.base);
  assert.equal(list.requestedBase, git(r.root, 'rev-parse', 'ahead'));
});

test('ci-targets answers an empty comparison when the base holds HEAD (OSS-RL P12 R12-2)', async (t) => {
  const r = planRepo(t);
  const branch = git(r.root, 'rev-parse', '--abbrev-ref', 'HEAD');
  git(r.root, 'checkout', '-qb', 'ahead');
  write(r.root, 'only/ahead.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'ahead');
  git(r.root, 'checkout', '-q', branch);
  for (const base of ['HEAD', 'ahead']) {
    const out = `.artifacts/ci/${base}.json`;
    const { exit, text, asked, list } = await ciTargets(r, base, { out });
    assert.equal(exit, 0, `R12-2: ${base}: ${text}`);
    assert.deepEqual(asked[0].changedPaths, [], base);
    assert.deepEqual(asked[0].comparison, { base: r.base, head: r.base }, base);
    assert.match(list.notices.join('\n'), /^no-change: /u, base);
  }
});

test('ci-targets lists every target when the CI plan cannot place a path and refuses a plan Nx did not answer (OSS-RL P12 R12-2)', async (t) => {
  const r = planRepo(t);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'change');
  const open = await ciTargets(r, r.base, {
    answer: { failOpen: 'uncovered-paths', uncovered: ['lib/a.mjs'] },
  });
  assert.equal(open.exit, 0, `R12-2: ${open.text}`);
  assert.equal(open.list.failOpen, 'uncovered-paths');
  assert.equal(open.list.targets.length, 3);
  assert.match(open.list.notices.join('\n'), /^uncovered-paths: .*lib\/a\.mjs/u);
  // The notice names five paths at most.
  for (const [count, says] of [
    [5, /cannot place p1, p2, p3, p4, p5, so it/u],
    [6, /cannot place p1, p2, p3, p4, p5 and 1 more, so it/u],
  ]) {
    const uncovered = Array.from({ length: count }, (_, index) => `p${index + 1}`);
    const answer = { failOpen: 'uncovered-paths', uncovered };
    const many = await ciTargets(r, r.base, { answer, out: `.artifacts/ci/open-${count}.json` });
    assert.match(many.list.notices.join('\n'), says, `R12-2: ${count} paths`);
  }
  for (const failOpen of ['nx-failed: spawnSync nx ENOENT', 'another-reason']) {
    const failed = await ciTargets(r, r.base, {
      answer: { failOpen },
      out: '.artifacts/ci/failed.json',
    });
    assert.equal(failed.exit, 1, `R12-2: ${failOpen}`);
    assert.equal(failed.list, null, 'R12-2: no list');
    assert.ok(failed.text.includes(failOpen), failed.text);
  }
});

test('ci-targets refuses a base that is no commit or shares none with HEAD, and an --out that is there (OSS-RL P12 R12-2)', async (t) => {
  const r = planRepo(t);
  const alone = git(r.root, 'commit-tree', '-m', 'alone', 'HEAD^{tree}');
  write(r.root, '.artifacts/ci/there.json', '{}');
  for (const [name, argv, says] of [
    ['no commit', ['--base', 'no-such-ref', '--out', '.artifacts/ci/x.json'], /names no commit/u],
    ['no shared commit', ['--base', alone, '--out', '.artifacts/ci/x.json'], /shares no commit/u],
    [
      'an --out that is there',
      ['--base', r.base, '--out', '.artifacts/ci/there.json'],
      /is there/u,
    ],
    ['no --out', ['--base', r.base], /--out is required/u],
    ['no --base', ['--out', '.artifacts/ci/x.json'], /--base is required/u],
    ['an unknown option', ['--base', r.base, '--other'], /--other/u],
  ]) {
    const { exit, text, asked } = await ciTargets(r, null, { argv });
    assert.equal(exit, 2, `R12-2: ${name}: ${text}`);
    assert.match(text, says, `R12-2: ${name}`);
    assert.deepEqual(asked, [], name);
  }
  assert.equal(existsSync(join(r.root, '.artifacts/ci/x.json')), false);
  assert.equal(readFileSync(join(r.root, '.artifacts/ci/there.json'), 'utf8'), '{}');
});

test('ci-targets names what the real CI plan names for a commit range (OSS-RL P12 R12-2)', async (t) => {
  const module = await load();
  assert.equal(typeof module.ciTargets, 'function', 'R12-2: ciTargets is not there');
  const head = git(REPO_ROOT, 'rev-parse', 'HEAD');
  const path = 'scripts/agents/common/evidence-selector.mjs';
  if (!existsSync(join(REPO_ROOT, 'node_modules', '.bin', 'nx'))) {
    t.diagnostic('Nx is not installed: the refusal is checked instead of the real targets');
    const plan = await module.knuCiPlan(REPO_ROOT, {
      comparison: { base: head, head },
      changedPaths: [path],
    });
    assert.match(plan.failOpen, /^nx-failed: /u);
    assert.throws(() => module.ciTargetNames(plan), /nx-failed: /u);
    return;
  }
  const before = spawnSync('git', ['-C', REPO_ROOT, 'rev-parse', '--verify', 'HEAD~1'], {
    encoding: 'utf8',
  });
  if (before.status !== 0) {
    t.diagnostic('HEAD has no parent in this checkout: no range to compare');
    return;
  }
  const base = before.stdout.trim();
  const changedPaths = execFileSync(
    'git',
    ['-C', REPO_ROOT, 'diff', '--name-only', '--no-renames', '-z', base, head],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
  const { planComparison } = await import(
    pathToFileURL(join(REPO_ROOT, 'scripts/ci/lanes/ci-plan.mjs')).href
  );
  const plan = planComparison({ comparison: { base, head }, changedPaths, cwd: REPO_ROOT });
  const list = await module.ciTargets(REPO_ROOT, { base });
  assert.deepEqual(
    list.targets,
    [...new Set(plan.rows.flatMap((row) => row.tasks))].sort(),
    `${base}..${head}`,
  );
  assert.ok(list.targets.length > 0);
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

// OSS-RL P7 ③a (plan 3.8 "③a agent harness CI 하위 선택 PR contract"): the CI sub-selection of the agent workflow
// suite, its base index supply and the integration branch miss report. RED names are the contract's R3 to R6.
async function needCi(name, red) {
  const module = await load();
  assert.equal(typeof module[name], 'function', `P7③a ${red}: ${name} is not there`);
  return module;
}

// closed (closed, exit 0, reads nothing changed) and nm (reads under node_modules/) leave the CI run; open (not closed),
// failed (exit 1 at the base), bare (no exit), untraced (no trace), r1 (changed test), r2 (reads a changed path), r3
// (lists a directory that gained a path) and new (not in the index) run.
const CI_INDEX = {
  's/closed.test.mjs': { wall: 30, exit: 0, reads: { 'lib/c.mjs': ['read'] }, closed: true },
  's/open.test.mjs': { wall: 5, exit: 0, reads: { 'lib/o.mjs': ['read'] }, closed: false },
  's/failed.test.mjs': { wall: 5, exit: 1, reads: { 'lib/f.mjs': ['read'] }, closed: true },
  's/bare.test.mjs': { wall: 5, reads: { 'lib/b.mjs': ['read'] }, closed: true },
  's/untraced.test.mjs': { wall: 5, exit: 0, reads: null, closed: false },
  's/r1.test.mjs': { wall: 5, exit: 0, reads: {}, closed: true },
  's/r2.test.mjs': { wall: 5, exit: 0, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  's/r3.test.mjs': { wall: 5, exit: 0, reads: { lib: ['list'] }, closed: true },
  's/nm.test.mjs': {
    wall: 5,
    exit: 0,
    reads: { 'node_modules/x/index.js': ['read'], 'lib/n.mjs': ['read'] },
    closed: true,
  },
};
const CI_SUITE = [...Object.keys(CI_INDEX), 's/new.test.mjs'];
const CI_DEVICE = { files: ['tool/selector.mjs'], prefixes: ['.github/actions/'] };
const CI_CHANGES = [
  { status: 'M', path: 's/r1.test.mjs' },
  { status: 'M', path: 'lib/a.mjs' },
  { status: 'A', path: 'lib/new.mjs' },
];

test('the CI selection leaves out only closed tests with exit 0 that no changed path reaches by R1 to R3 (P7③a RED R3)', async () => {
  const { ciSelection } = await needCi('ciSelection', 'R3');
  const select = (options) =>
    ciSelection({
      entries: CI_INDEX,
      indexCommit: 'a'.repeat(40),
      indexRuntime: 'v26.0.0',
      changes: CI_CHANGES,
      suiteTests: CI_SUITE,
      device: CI_DEVICE,
      runtime: 'v26.0.0',
      ...options,
    });
  const selected = select({});
  assert.equal(selected.mode, 'select');
  assert.deepEqual(selected.run, [
    's/open.test.mjs',
    's/failed.test.mjs',
    's/bare.test.mjs',
    's/untraced.test.mjs',
    's/r1.test.mjs',
    's/r2.test.mjs',
    's/r3.test.mjs',
    's/new.test.mjs',
  ]);
  assert.deepEqual(selected.excluded, [
    {
      test: 's/closed.test.mjs',
      reason: 'closed in the index of aaaaaaaaaaaa, exit 0, reads no changed path',
    },
    {
      test: 's/nm.test.mjs',
      reason: 'closed in the index of aaaaaaaaaaaa, exit 0, reads no changed path',
    },
  ]);
  // A test that reads under node_modules/ runs when a dependency file changes, wherever the package.json is.
  for (const path of [
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'package.json',
    'apps/x/package.json',
  ])
    assert.deepEqual(
      select({ changes: [{ status: 'M', path }] }).excluded.map((entry) => entry.test),
      ['s/closed.test.mjs', 's/r1.test.mjs', 's/r2.test.mjs', 's/r3.test.mjs'],
      path,
    );
  assert.deepEqual(
    select({ changes: [{ status: 'M', path: 'docs/x.md' }] }).excluded.map((entry) => entry.test),
    ['s/closed.test.mjs', 's/r1.test.mjs', 's/r2.test.mjs', 's/r3.test.mjs', 's/nm.test.mjs'],
  );
  // Whole suite: a selection device path, a dev push, no base index, the default full, another Node.js, unknown changes.
  const whole = (options) => {
    const result = select(options);
    assert.deepEqual(result.run, CI_SUITE);
    assert.deepEqual(result.excluded, []);
    return [result.mode, result.reason];
  };
  assert.deepEqual(whole({ changes: [{ status: 'M', path: 'tool/selector.mjs' }] }), [
    'full',
    'selection-device-changed: tool/selector.mjs',
  ]);
  assert.deepEqual(
    whole({ changes: [{ status: 'A', path: '.github/actions/setup/action.yml' }] }),
    ['full', 'selection-device-changed: .github/actions/setup/action.yml'],
  );
  assert.deepEqual(whole({ mode: 'full' }), ['full', 'full-run']);
  assert.deepEqual(whole({ entries: null, indexState: 'run-not-found' }), [
    'full',
    'run-not-found',
  ]);
  assert.deepEqual(whole({ entries: null }), ['full', 'index-missing']);
  assert.deepEqual(whole({ defaultMode: 'full' }), ['full', 'default-full']);
  assert.deepEqual(whole({ runtime: 'v26.1.0' }), ['full', 'runtime-changed']);
  assert.deepEqual(whole({ changes: null }), ['full', 'changes-unknown']);
});

test('a changed path under a copied directory reaches the test that copied it (P7③a review r1)', async () => {
  const { selectTests, ciSelection } = await needCi('ciSelection', 'R3');
  // A recursive copy (`cp`·`cpSync`) reads every file under its source inside Node, and the trace keeps only the source.
  const index = {
    's/copy.test.mjs': { closed: true, exit: 0, reads: { 'fix/dir': ['copy', 'exists'] } },
    's/stat.test.mjs': { closed: true, exit: 0, reads: { 'fix/dir': ['exists'] } },
    's/file.test.mjs': { closed: true, exit: 0, reads: { 'fix/dir.json': ['copy'] } },
  };
  const tests = Object.keys(index);
  for (const [status, path] of [
    ['M', 'fix/dir/a.json'],
    ['A', 'fix/dir/deep/n.json'],
    ['D', 'fix/dir/a.json'],
  ]) {
    const changes = [{ status, path }];
    assert.deepEqual(
      selectTests(index, changes, tests),
      { tests: [{ test: 's/copy.test.mjs', rules: ['R2'] }], unread: [] },
      `P7③a review r1: a changed path under a copied directory reaches the test that copied it (${status} ${path})`,
    );
    assert.deepEqual(
      ciSelection({
        entries: index,
        indexCommit: 'a'.repeat(40),
        indexRuntime: 'v26.0.0',
        runtime: 'v26.0.0',
        changes,
        suiteTests: tests,
        device: CI_DEVICE,
      }).run,
      ['s/copy.test.mjs'],
      `P7③a review r1: the CI selection runs the test that copied the directory (${status} ${path})`,
    );
  }
  // The copied path itself, and a path that only begins with its name.
  assert.deepEqual(selectTests(index, [{ status: 'M', path: 'fix/dir.json' }], tests).tests, [
    { test: 's/file.test.mjs', rules: ['R2'] },
  ]);
  assert.deepEqual(selectTests(index, [{ status: 'M', path: 'fix/dirx/a.json' }], tests), {
    tests: [],
    unread: ['fix/dirx/a.json'],
  });
});

test('the selection device paths are computed from the selector, the trace and the CI plan and workflow (P7③a RED R3)', async () => {
  const { selectionDevicePaths, CI_SELECTION } = await needCi('selectionDevicePaths', 'R3');
  assert.equal(CI_SELECTION, 'select');
  const device = selectionDevicePaths(REPO_ROOT);
  // The base's import closure of the selector and the trace (readiness measure/import-closure.log), the suite runner,
  // the CI plan and row runner, the agent target, Nx, the workflow, the root package.json and the actions.
  for (const path of [
    'scripts/agents/common/evidence-selector.mjs',
    'scripts/agents/common/runner-read-trace.mjs',
    'scripts/agents/common/evidence-summary.mjs',
    'scripts/artifacts/paths.mjs',
    'scripts/artifacts/workspace-layout.mjs',
    'scripts/ci/lanes/classify-changes.mjs',
    'scripts/ci/lanes/affected-projects.mjs',
    'scripts/ci/lanes/repo-policy-test-files.mjs',
    'scripts/ci/lanes/run-repo-policy.mjs',
    'scripts/ci/lanes/ci-plan.mjs',
    'scripts/ci/lanes/run-ci-row.mjs',
    'scripts/ci/agents/project.json',
    'nx.json',
    '.github/workflows/ci.yml',
    'package.json',
  ])
    assert.ok(device.files.includes(path), path);
  assert.deepEqual(device.prefixes, ['.github/actions/']);
  // The suite runner loads the selector by its repository path only for the agent workflow row, so that row's target
  // must read the selector's paths itself (scripts/agents/** through agentSurface, the CI modules through
  // repoPolicySurface).
  const target = JSON.parse(readFileSync(join(REPO_ROOT, 'scripts/ci/agents/project.json'), 'utf8'))
    .targets['ci:test'];
  assert.equal(
    target.options.command,
    'node scripts/ci/lanes/run-repo-policy.mjs --suite agent-workflow',
  );
  const named = JSON.parse(readFileSync(join(REPO_ROOT, 'nx.json'), 'utf8')).namedInputs;
  assert.ok(
    target.inputs.includes('agentSurface'),
    'P7③a R3: the agent workflow target reads agentSurface',
  );
  assert.ok(named.agentSurface.includes('{workspaceRoot}/scripts/agents/**/*'));
  assert.ok(target.inputs.includes('repoPolicySurface'));
  assert.ok(named.repoPolicySurface.includes('{workspaceRoot}/scripts/ci/**/*'));
});

// The suite runner hands the agent workflow suite to the selector's CI run only on that suite's CI row (KNU_AGENT_CI set
// and exactly `--suite agent-workflow`). Every other run, the repository policy targets that share the runner and a local
// `pnpm test:repo-policy` among them, runs its tests with node --test and does not load the selector.
test('the suite runner hands only the agent workflow CI row to the selector (P7③a RED R3)', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'suite-runner-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const directory of [
    'artifacts',
    'ci/agents',
    'ci/lanes',
    'git',
    'infra',
    'observability',
    'ops',
    'repo',
  ])
    mkdirSync(join(root, 'scripts', directory), { recursive: true });
  for (const name of ['run-repo-policy.mjs', 'repo-policy-test-files.mjs'])
    writeFileSync(
      join(root, 'scripts/ci/lanes', name),
      readFileSync(join(REPO_ROOT, 'scripts/ci/lanes', name)),
    );
  const passing = (name) => `import test from 'node:test';\ntest('${name}', () => {});\n`;
  writeFileSync(join(root, 'scripts/ci/agents/a.test.mjs'), passing('a'));
  writeFileSync(join(root, 'scripts/repo/r.test.mjs'), passing('r'));
  mkdirSync(join(root, 'scripts/agents/common'), { recursive: true });
  writeFileSync(
    join(root, 'scripts/agents/common/evidence-selector.mjs'),
    `import { writeFileSync } from 'node:fs';
export async function ciRun({ root, tests, context }) {
  writeFileSync(process.env.SELECTOR_CALL, JSON.stringify({ root, tests, context }));
  return 7;
}
`,
  );
  const call = join(root, 'call.json');
  const runner = (args, extra) => {
    rmSync(call, { force: true });
    const env = { ...process.env, SELECTOR_CALL: call };
    delete env.KNU_AGENT_CI;
    const result = spawnSync(process.execPath, ['scripts/ci/lanes/run-repo-policy.mjs', ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...env, ...extra },
    });
    return {
      status: result.status,
      call: existsSync(call) ? JSON.parse(readFileSync(call, 'utf8')) : null,
    };
  };
  const context = JSON.stringify({ schema: 'knu-agent-ci/v1', mode: 'pr' });
  assert.deepEqual(
    runner(['--suite', 'agent-workflow'], { KNU_AGENT_CI: context }),
    { status: 7, call: { root, tests: ['scripts/ci/agents/a.test.mjs'], context } },
    'P7③a R3: the agent workflow CI row runs the selector with its suite tests and the CI context',
  );
  for (const [args, extra] of [
    [['--suite', 'agent-workflow'], {}],
    [['--suite', 'repo-policy', '--directory', 'scripts/repo'], { KNU_AGENT_CI: context }],
    [['--suite', 'repo-policy'], { KNU_AGENT_CI: context }],
    [[], { KNU_AGENT_CI: context }],
  ])
    assert.deepEqual(
      runner(args, extra),
      { status: 0, call: null },
      `P7③a R3: ${args.join(' ') || 'no arguments'} ${extra.KNU_AGENT_CI ? 'with' : 'without'} KNU_AGENT_CI runs node --test`,
    );
});

// The CI selection run under the read trace reads no repository path outside the selection device paths but the test
// listing of the suite runner: a setting it read would be a path whose change the selection does not see.
test('the CI selection reads only selection device paths under the read trace (P7③a RED R3)', async (t) => {
  const { selectionDevicePaths } = await needCi('selectionDevicePaths', 'R3');
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-device-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const head = git(REPO_ROOT, 'rev-parse', 'HEAD');
  write(
    dir,
    'driver.mjs',
    [
      "import { writeFileSync } from 'node:fs';",
      "import { pathToFileURL } from 'node:url';",
      'const [root, head, result] = process.argv.slice(2);',
      'const selector = await import(pathToFileURL(`${root}/scripts/agents/common/evidence-selector.mjs`).href);',
      'const list = await import(pathToFileURL(`${root}/scripts/ci/lanes/repo-policy-test-files.mjs`).href);',
      "const tests = list.selectTestFiles(root, ['--suite', 'agent-workflow']);",
      'const index = Object.fromEntries(tests.map((test) => [test, { wall: 1, exit: 0, reads: {}, closed: true }]));',
      'const ran = [];',
      'const code = await selector.ciRun({',
      '  root,',
      '  tests,',
      "  context: JSON.stringify({ schema: selector.CI_CONTEXT_SCHEMA, mode: 'pr', base: head, head, changes: [{ status: 'M', path: 'docs/p7-sample.md' }] }),",
      '  environment: {},',
      "  fetch: () => ({ state: 'fetched', runId: 1, value: { schema: 'evidence-selector-index/v1', commit: head, runtime: { node: process.version }, index } }),",
      '  run: (command, args) => { ran.push(args); return { status: 0 }; },',
      '  out: () => {},',
      '});',
      'writeFileSync(result, JSON.stringify({ code, ran }));',
      '',
    ].join('\n'),
  );
  const traceFile = join(dir, 'trace.json');
  execFileSync(
    process.execPath,
    [
      join(REPO_ROOT, 'scripts/agents/common/runner-read-trace.mjs'),
      '--header',
      `device paths sha256:${'0'.repeat(64)}`,
      '--out',
      traceFile,
      '--log',
      join(dir, 'trace.log'),
      '--root',
      REPO_ROOT,
      '--',
      process.execPath,
      join(dir, 'driver.mjs'),
      REPO_ROOT,
      head,
      join(dir, 'result.json'),
    ],
    { encoding: 'utf8' },
  );
  // Every test is closed and reads nothing: the docs change leaves the whole suite out and runs nothing.
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8')), {
    code: 0,
    ran: [],
  });
  const device = selectionDevicePaths(REPO_ROOT);
  const trace = JSON.parse(readFileSync(traceFile, 'utf8'));
  const outside = trace.reads.filter(
    ({ path, kinds }) =>
      path !== '' &&
      path !== '.' &&
      !device.files.includes(path) &&
      !device.prefixes.some((prefix) => path.startsWith(prefix)) &&
      !(kinds.every((kind) => kind === 'list') && path.startsWith('scripts')),
  );
  assert.deepEqual(outside, []);
});

// The index the dev push CI run built (`source.kind: 'ci'`, as `fetch` writes it).
const writeCiIndex = (root, path, commit, index) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    JSON.stringify({
      schema: 'evidence-selector-index/v1',
      commit,
      runtime: { node: process.version },
      source: { kind: 'ci', runId: '1' },
      index,
    }),
  );
};
// The plan fixture's index with every test exit 0, and t/ag-w an agent workflow test without a closed trace.
const CI_PLAN_INDEX = {
  ...Object.fromEntries(
    Object.entries(PLAN_REPO_INDEX).map(([test, entry]) => [test, { ...entry, exit: 0 }]),
  ),
  't/ag-w.test.mjs': { wall: 20, exit: 0, reads: { 'other/w.mjs': ['read'] }, closed: false },
};
function ciPlanRepo(t) {
  const r = planRepo(t);
  write(r.root, 't/ag-w.test.mjs', '\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'ag-w');
  return { root: r.root, base: git(r.root, 'rev-parse', 'HEAD') };
}

test('the run plan lists the tests the CI leaves out as closed and unaffected, not as gap rows (P7③a RED R4)', async (t) => {
  const { writeRunPlan, indexPath } = await load();
  const { runnerGapIssues, GAP_RECEIVERS } =
    await import('../../../agents/common/evidence-summary.mjs');
  const r = ciPlanRepo(t);
  writeCiIndex(r.root, indexPath(r.root, r.base), r.base, CI_PLAN_INDEX);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'lib');
  const out = join(r.root, '.artifacts/run/plan.json');
  const { plan } = await writeRunPlan(r.root, { base: r.base, out, limitSeconds: 100 });
  assert.equal(plan.mode, 'select');
  assert.ok(
    plan.ci && plan.closedUnaffected,
    'P7③a R4: the run plan records the CI selection and its closed list',
  );
  assert.deepEqual(plan.ci, {
    state: 'read',
    suite: 'agent-workflow',
    mode: 'select',
    reason: 'closed-unaffected-excluded',
    run: 1,
    excluded: 1,
  });
  // t/ag-v is closed and unaffected: the CI leaves it out, so it is no gap. t/ag-w has no closed trace: the CI runs it.
  assert.deepEqual(plan.closedUnaffected, {
    list: '.artifacts/run/plan.closed.txt',
    tests: ['t/ag-v.test.mjs'],
  });
  assert.equal(
    readFileSync(join(r.root, '.artifacts/run/plan.closed.txt'), 'utf8'),
    't/ag-v.test.mjs\n',
  );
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
  assert.equal(readFileSync(join(r.root, list), 'utf8'), 't/ag-w.test.mjs\nt/u.test.mjs\n');
  assert.deepEqual(plan.unselected, { [list]: 2 });
  assert.ok(!plan.gaps.some((gap) => gap.check.includes('t/ag-v.test.mjs')));
  // The gap rows carried into the runner evidence pass the evidence summary check with its four receivers.
  assert.deepEqual(GAP_RECEIVERS, ['ci', 'post-run', 'post-merge', 'none']);
  assert.deepEqual(runnerGapIssues(plan.gaps), []);
});

test('a suite test has its CI lane on only when the CI selection runs it (P7③a RED R4)', async (t) => {
  const { knuCiLanes } = await load();
  const r = ciPlanRepo(t);
  const lanes = (ciRun) => knuCiLanes(r.root, ['lib/a.mjs'], { ciRun });
  const select = await lanes({ mode: 'select', run: new Set(['t/ag-w.test.mjs']) });
  assert.equal(
    select.laneOn('t/ag-v.test.mjs'),
    false,
    'P7③a R4: a test the CI leaves out has its lane off',
  );
  assert.equal(select.laneOn('t/ag-w.test.mjs'), true);
  assert.equal(select.laneOn('t/u.test.mjs'), true);
  const unknown = await lanes(null);
  assert.equal(unknown.laneOn('t/ag-v.test.mjs'), false);
  assert.equal(unknown.laneOn('t/u.test.mjs'), true);
  assert.equal((await lanes({ mode: 'full' })).laneOn('t/ag-v.test.mjs'), true);
});

test('with an index the CI did not build the run plan runs every target test (P7③a RED R4)', async (t) => {
  const { runPlan, indexPath } = await load();
  const r = ciPlanRepo(t);
  // `index` builds the index in a local clone. The CI selects from the index its dev push run built and the plan's times
  // are that run's, so the plan reads no other index: the round runs every target test, as without an index.
  writeIndex(r.root, indexPath(r.root, r.base), r.base, CI_PLAN_INDEX, { kind: 'local' });
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'lib');
  const { plan, lists } = await runPlan(r.root, {
    base: r.base,
    out: join(r.root, '.artifacts/p.json'),
    limitSeconds: 100,
  });
  assert.equal(plan.mode, 'full', 'P7③a R4: a local index is not the base index of the run plan');
  assert.equal(plan.reason, 'index-not-from-ci');
  assert.equal(plan.index.matchesBase, false);
  assert.equal(plan.local.length, plan.universe);
  assert.deepEqual(plan.gaps, []);
  assert.deepEqual(plan.closedUnaffected, { list: null, tests: [] });
  assert.deepEqual(lists, {});
  // With the index the CI built, a selection device path makes the CI run the whole suite: the suite's rows go to ci.
  writeIndex(r.root, indexPath(r.root, r.base), r.base, CI_PLAN_INDEX);
  write(
    r.root,
    'scripts/ci/lanes/classify-changes.mjs',
    `${readFileSync(join(r.root, 'scripts/ci/lanes/classify-changes.mjs'), 'utf8')}// x\n`,
  );
  git(r.root, 'commit', '-qam', 'device');
  const device = await runPlan(r.root, {
    base: r.base,
    out: join(r.root, '.artifacts/p.json'),
    limitSeconds: 100,
  });
  assert.equal(device.plan.mode, 'select');
  assert.equal(device.plan.ci.mode, 'full');
  assert.equal(
    device.plan.ci.reason,
    'selection-device-changed: scripts/ci/lanes/classify-changes.mjs',
  );
  assert.deepEqual(device.plan.closedUnaffected, { list: null, tests: [] });
});

test('the run plan resolves --base to the merge-base with HEAD and writes its index and changed paths (P7③a RED R4)', async (t) => {
  const { runPlan, indexPath } = await load();
  const r = ciPlanRepo(t);
  writeCiIndex(r.root, indexPath(r.root, r.base), r.base, CI_PLAN_INDEX);
  const main = git(r.root, 'rev-parse', '--abbrev-ref', 'HEAD');
  git(r.root, 'checkout', '-qb', 'side');
  write(r.root, 'side/x.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'side');
  const side = git(r.root, 'rev-parse', 'HEAD');
  git(r.root, 'checkout', '-q', main);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'lib');
  const { plan } = await runPlan(r.root, { base: side, out: join(r.root, '.artifacts/p.json') });
  assert.equal(plan.base, r.base, 'P7③a R4: the plan compares from the merge-base');
  assert.equal(plan.requestedBase, side);
  assert.equal(plan.index.matchesBase, true);
  assert.equal(plan.mode, 'select');
  assert.deepEqual(plan.changedPaths, ['lib/a.mjs']);
});

// A stub of `gh`: run list answers `runs`, run download writes `file` (a value or text) as <sha>.json.
function ghStub({ runs = [{ databaseId: 7 }], listStatus = 0, download = 0, file }) {
  const calls = [];
  const run = (command, args) => {
    calls.push([command, ...args]);
    if (args[0] === 'run' && args[1] === 'list')
      return { status: listStatus, stdout: listStatus ? '' : JSON.stringify(runs), stderr: '' };
    if (args[0] === 'run' && args[1] === 'download') {
      if (download !== 0) return { status: download, stdout: '', stderr: 'no artifact' };
      const dir = args[args.indexOf('--dir') + 1];
      const name = args[args.indexOf('--name') + 1];
      const sha = name.slice('evidence-selector-index-'.length);
      writeFileSync(
        join(dir, `${sha}.json`),
        typeof file === 'string' ? file : JSON.stringify(file),
      );
      return { status: 0, stdout: '', stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'unexpected' };
  };
  return { run, calls };
}

test('fetch takes the dev push run artifact of a commit and names why it has none (P7③a RED R5)', async () => {
  const { fetchIndex } = await needCi('fetchIndex', 'R5');
  const sha = 'b'.repeat(40);
  const good = { schema: 'evidence-selector-index/v1', commit: sha, index: { 't/a.test.mjs': {} } };
  const stub = ghStub({ file: good });
  assert.deepEqual(fetchIndex('/repo', { sha, repository: 'o/r', run: stub.run }), {
    state: 'fetched',
    runId: 7,
    value: good,
  });
  assert.deepEqual(stub.calls[0], [
    'gh',
    'run',
    'list',
    '--workflow',
    'ci.yml',
    '--branch',
    'dev',
    '--event',
    'push',
    '--commit',
    sha,
    '--json',
    'databaseId',
    '--limit',
    '20',
    '--repo',
    'o/r',
  ]);
  assert.deepEqual(stub.calls[1].slice(0, 6), [
    'gh',
    'run',
    'download',
    '7',
    '--name',
    `evidence-selector-index-${sha}`,
  ]);
  const state = (options) => fetchIndex('/repo', { sha, run: ghStub(options).run }).state;
  assert.equal(state({ listStatus: 1 }), 'gh-failed');
  assert.equal(state({ runs: [] }), 'run-not-found');
  assert.equal(state({ download: 1 }), 'artifact-missing');
  assert.equal(state({ file: '{' }), 'index-unreadable');
  assert.equal(state({ file: { ...good, schema: 'other/v1' } }), 'index-schema-mismatch');
  assert.equal(state({ file: { ...good, commit: 'c'.repeat(40) } }), 'index-commit-mismatch');
  assert.equal(
    fetchIndex('/repo', {
      sha,
      run: () => ({ error: new Error('spawn gh ENOENT'), status: null }),
    }).state,
    'gh-failed',
  );
});

test('the fetch command writes only a matching index of the merge-base and the plan without one is full (P7③a RED R5)', async (t) => {
  const { main, indexPath, runPlan } = await needCi('fetchIndex', 'R5');
  const r = ciPlanRepo(t);
  write(r.root, 'lib/a.mjs', 'export const a = 2;\n');
  git(r.root, 'commit', '-qam', 'lib');
  const messages = [];
  const io = (fetch) => ({
    cwd: r.root,
    out: (line) => messages.push(line),
    error: (line) => messages.push(line),
    fetch,
  });
  const asked = [];
  const missing = (root, { sha }) => {
    asked.push(sha);
    return { state: 'index-commit-mismatch' };
  };
  assert.equal(await main(['fetch', '--base', 'HEAD~1'], io(missing)), 1);
  assert.match(
    messages.at(-1),
    new RegExp(`evidence-selector fetch ${r.base} failed: index-commit-mismatch`, 'u'),
  );
  assert.equal(existsSync(indexPath(r.root, r.base)), false);
  const full = await runPlan(r.root, { base: r.base, out: join(r.root, '.artifacts/p.json') });
  assert.equal(full.plan.mode, 'full');
  assert.equal(full.plan.reason, 'index-missing');
  const value = {
    schema: 'evidence-selector-index/v1',
    commit: r.base,
    source: { kind: 'ci', runId: '9' },
    index: CI_PLAN_INDEX,
  };
  assert.equal(
    await main(
      ['fetch', '--base', r.base],
      io(() => ({ state: 'fetched', runId: 9, value })),
    ),
    0,
  );
  assert.deepEqual(JSON.parse(readFileSync(indexPath(r.root, r.base), 'utf8')), value);
  assert.equal(
    (await runPlan(r.root, { base: r.base, out: join(r.root, '.artifacts/p.json') })).plan.mode,
    'select',
  );
  // --base is resolved to the merge-base with HEAD before the download.
  const main2 = git(r.root, 'rev-parse', '--abbrev-ref', 'HEAD');
  git(r.root, 'checkout', '-qb', 'side', r.base);
  write(r.root, 'side/x.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'side');
  const side = git(r.root, 'rev-parse', 'HEAD');
  git(r.root, 'checkout', '-q', main2);
  asked.length = 0;
  await main(['fetch', '--base', side], io(missing));
  assert.deepEqual(asked, [r.base]);
  assert.equal(await main(['fetch'], io(missing)), 2);
  assert.equal(await main(['fetch', '--base', 'no-such-commit'], io(missing)), 2);
});

// The CI row fixture: two agent workflow suite tests (t/ag-*), one failing when FAIL is set in its file.
function ciRowRepo(t, { failing = false } = {}) {
  const r = planRepo(t);
  write(r.root, 't/ag-v.test.mjs', "import test from 'node:test';\ntest('v', () => {});\n");
  write(
    r.root,
    't/ag-x.test.mjs',
    failing
      ? "import test from 'node:test';\ntest('x', () => { throw new Error('x fails'); });\n"
      : "import test from 'node:test';\ntest('x', () => {});\n",
  );
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'row');
  return { root: r.root, before: r.base, head: git(r.root, 'rev-parse', 'HEAD') };
}
const SUITE_FIXTURE = ['t/ag-v.test.mjs', 't/ag-x.test.mjs'];
const ciEnvironment = (t) => {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-runner-')));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  return {
    RUNNER_TEMP: temp,
    GITHUB_STEP_SUMMARY: join(temp, 'summary.md'),
    GITHUB_RUN_ID: '42',
  };
};
const fullContext = (before, head, changes) =>
  JSON.stringify({
    schema: 'knu-agent-ci/v1',
    mode: 'full',
    base: before,
    head,
    strategy: 'event-sha',
    changes,
  });

test('the dev push row builds the commit index of every target test and fails on a failed suite test (P7③a RED R5)', async (t) => {
  const { ciRun, ciIndexOutput } = await needCi('ciRun', 'R5');
  for (const failing of [false, true]) {
    const r = ciRowRepo(t, { failing });
    const environment = ciEnvironment(t);
    const lines = [];
    const code = await ciRun({
      root: r.root,
      tests: SUITE_FIXTURE,
      context: fullContext(null, r.head, null),
      environment,
      fetch: () => assert.fail('no pushed range: nothing to fetch'),
      out: (line) => lines.push(line),
      concurrency: 2,
    });
    assert.equal(code, failing ? 1 : 0, `failing ${failing}`);
    const index = JSON.parse(readFileSync(ciIndexOutput(r.head, environment), 'utf8'));
    assert.equal(index.schema, 'evidence-selector-index/v1');
    assert.equal(index.commit, r.head);
    assert.deepEqual(index.source, { kind: 'ci', runId: '42' });
    assert.equal(index.runtime.node, process.version);
    assert.deepEqual(Object.keys(index.index), [
      't/a.test.mjs',
      't/ag-v.test.mjs',
      't/ag-x.test.mjs',
      't/b.test.mjs',
      't/u.test.mjs',
    ]);
    assert.equal(index.index['t/ag-x.test.mjs'].exit, failing ? 1 : 0);
    assert.equal(index.index['t/ag-v.test.mjs'].closed, true);
    const summary = readFileSync(environment.GITHUB_STEP_SUMMARY, 'utf8');
    assert.match(summary, /^- mode: full \(dev push\)/mu);
    assert.match(summary, new RegExp(`artifact evidence-selector-index-${r.head}`, 'u'));
    assert.match(
      summary,
      failing ? /^- failed suite tests: `t\/ag-x\.test\.mjs`$/mu : /^- failed suite tests: none$/mu,
    );
    assert.match(
      summary,
      /^- missed by the pull request selection: not checked \(no-pushed-range\)$/mu,
    );
  }
});

// OSS-RL P7 ③a operator sweep: the input edges the CI selection reads (git name-status, the import walk, the CI context,
// the index output path), the closing checks a fixture of the RED tests did not separate, fetch moving on to the next
// run, and the dev push row's per-test lines and other-suite failures.
test('the changed paths, the import walk, the CI context and the index path read their input edges (P7③a operator sweep)', async (t) => {
  const { nameStatus, importClosure, readCiContext, ciIndexOutput } = await needCi(
    'readCiContext',
    'R3',
  );
  assert.deepEqual(nameStatus('A\0a\0D\0d\0T\0t\0M\0m\0'), [
    { status: 'A', path: 'a' },
    { status: 'D', path: 'd' },
    { status: 'M', path: 't' },
    { status: 'M', path: 'm' },
  ]);
  // A status without its path ends the list.
  assert.deepEqual(nameStatus('M\0a\0D'), [{ status: 'M', path: 'a' }]);
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-selector-closure-')));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, 'repo');
  mkdirSync(join(root, 'dir'), { recursive: true });
  writeFileSync(join(parent, 'outside.mjs'), '');
  writeFileSync(
    join(root, 'a.mjs'),
    "import './b.mjs';\nimport './missing.mjs';\nimport '../outside.mjs';\n",
  );
  writeFileSync(join(root, 'b.mjs'), '');
  // A directory entry cannot be read and is skipped; a missing module and one outside the root are not walked.
  assert.deepEqual(importClosure(root, ['dir', 'a.mjs']), ['a.mjs', 'b.mjs', 'dir']);
  const schema = 'knu-agent-ci/v1';
  const sha = 'a'.repeat(40);
  assert.equal(readCiContext(JSON.stringify({ schema, mode: 'push' })), null);
  assert.equal(readCiContext(JSON.stringify({ schema: 'other/v1', mode: 'pr' })), null);
  assert.deepEqual(
    readCiContext(
      JSON.stringify({
        schema,
        mode: 'pr',
        base: 'main',
        head: 'h',
        changes: [{ path: 'b', status: 'M' }],
      }),
    ),
    { mode: 'pr', base: null, head: 'h', changes: [{ path: 'b', status: 'M' }] },
  );
  // A change entry it does not know makes the changes unknown (the row runs the whole suite), not a shorter list.
  for (const entry of [{ path: 'a', status: 'R' }, { path: 1, status: 'M' }, null])
    assert.equal(
      readCiContext(
        JSON.stringify({ schema, mode: 'pr', changes: [entry, { path: 'b', status: 'M' }] }),
      ).changes,
      null,
      `P7③a review r1: an unknown change entry makes the changes unknown (${JSON.stringify(entry)})`,
    );
  assert.deepEqual(readCiContext(JSON.stringify({ schema, mode: 'full', base: sha, head: 5 })), {
    mode: 'full',
    base: sha,
    head: null,
    changes: null,
  });
  assert.equal(
    ciIndexOutput('s', { RUNNER_TEMP: '/runner' }),
    '/runner/evidence-selector-index/s.json',
  );
  assert.equal(ciIndexOutput('s', {}), join(tmpdir(), 'evidence-selector-index', 's.json'));
});

test('the CI selection runs an entry without reads and a node_modules reader when any changed path is a dependency file (P7③a operator sweep)', async () => {
  const { ciSelection } = await needCi('ciSelection', 'R3');
  const entries = {
    's/none.test.mjs': { reads: null, closed: true, exit: 0 },
    's/nm.test.mjs': { reads: { 'node_modules/x/i.js': ['read'] }, closed: true, exit: 0 },
    's/c.test.mjs': { reads: { 'lib/c.mjs': ['read'] }, closed: true, exit: 0 },
  };
  const selection = ciSelection({
    entries,
    indexCommit: 'b'.repeat(40),
    changes: [
      { status: 'M', path: 'pnpm-lock.yaml' },
      { status: 'M', path: 'docs/x.md' },
    ],
    suiteTests: Object.keys(entries),
    device: { files: [], prefixes: [] },
  });
  assert.deepEqual(selection.run, ['s/none.test.mjs', 's/nm.test.mjs']);
  assert.deepEqual(
    selection.excluded.map(({ test }) => test),
    ['s/c.test.mjs'],
  );
});

test('fetch fails on a failed list and tries the next run after a run without a usable index (P7③a operator sweep)', async () => {
  const { fetchIndex } = await needCi('fetchIndex', 'R5');
  const sha = 'b'.repeat(40);
  const good = { schema: 'evidence-selector-index/v1', commit: sha, index: {} };
  assert.equal(
    fetchIndex('/repo', {
      sha,
      run: (command, args) =>
        args[1] === 'list'
          ? { status: 1, stdout: JSON.stringify([{ databaseId: 7 }]), stderr: 'failed' }
          : assert.fail('no download after a failed list'),
    }).state,
    'gh-failed',
  );
  assert.equal(
    fetchIndex('/repo', { sha, run: ghStub({ file: { ...good, index: 'x' } }).run }).state,
    'index-schema-mismatch',
  );
  const twoRuns = (first) => (command, args) => {
    if (args[1] === 'list')
      return { status: 0, stdout: JSON.stringify([{ databaseId: 1 }, { databaseId: 2 }]) };
    const value = args[2] === '1' ? first : good;
    if (value === 'missing') return { status: 1, stdout: '', stderr: 'no artifact' };
    writeFileSync(
      join(args[args.indexOf('--dir') + 1], `${sha}.json`),
      typeof value === 'string' ? value : JSON.stringify(value),
    );
    return { status: 0, stdout: '', stderr: '' };
  };
  for (const first of [
    'missing',
    '{',
    { ...good, schema: 'other/v1' },
    { ...good, commit: 'c'.repeat(40) },
  ])
    assert.deepEqual(
      fetchIndex('/repo', { sha, run: twoRuns(first) }),
      { state: 'fetched', runId: 2, value: good },
      JSON.stringify(first),
    );
});

test('the dev push row prints each test result and names failed tests of other suites without fetching an unknown range (P7③a operator sweep)', async (t) => {
  const { ciRun } = await needCi('ciRun', 'R5');
  const r = ciRowRepo(t);
  write(
    r.root,
    't/u.test.mjs',
    "import test from 'node:test';\ntest('u', () => { throw new Error('u fails'); });\n",
  );
  git(r.root, 'commit', '-qam', 'u fails');
  const head = git(r.root, 'rev-parse', 'HEAD');
  const environment = ciEnvironment(t);
  const lines = [];
  const code = await ciRun({
    root: r.root,
    tests: SUITE_FIXTURE,
    // A known base without the changed paths (they were too long to hand over) is no range to check.
    context: fullContext(r.before, head, null),
    environment,
    fetch: () => assert.fail('no changed paths: nothing to fetch'),
    out: (line) => lines.push(line),
    concurrency: 2,
  });
  assert.equal(code, 0);
  assert.ok(
    lines.some((line) => line.startsWith('ok t/ag-v.test.mjs ')),
    'ok line',
  );
  assert.ok(
    lines.some((line) => line.startsWith('not ok t/u.test.mjs ')),
    'not ok line',
  );
  const summary = readFileSync(environment.GITHUB_STEP_SUMMARY, 'utf8');
  assert.match(
    summary,
    /^- failed tests of other suites under the read trace \(this row does not fail on them; their own rows run them without the trace\): `t\/u\.test\.mjs`$/mu,
    'P7③a review r1: the dev push row says it does not fail on other suites under the trace',
  );
  assert.match(summary, /^- failed suite tests: none$/mu);
});

test('the dev push row names a failed suite test the pull request selection of the pushed range left out (P7③a RED R6)', async (t) => {
  const { ciRun, missReport } = await needCi('missReport', 'R6');
  const before = 'd'.repeat(40);
  const changes = [{ status: 'M', path: 'lib/a.mjs' }];
  const device = { files: [], prefixes: [] };
  const beforeIndex = {
    't/ag-v.test.mjs': { wall: 1, exit: 0, reads: { 'lib/a.mjs': ['read'] }, closed: true },
    't/ag-x.test.mjs': { wall: 1, exit: 0, reads: { 'other/x.mjs': ['read'] }, closed: true },
  };
  const fetched = {
    state: 'fetched',
    runId: 3,
    value: { index: beforeIndex, runtime: { node: process.version } },
  };
  const report = missReport({
    failed: ['t/ag-v.test.mjs', 't/ag-x.test.mjs'],
    before,
    changes,
    suiteTests: SUITE_FIXTURE,
    device,
    fetched,
    runtime: process.version,
  });
  assert.deepEqual(report, {
    state: 'checked',
    selection: 'select',
    reason: 'closed-unaffected-excluded',
    missed: ['t/ag-x.test.mjs'],
  });
  assert.deepEqual(
    missReport({
      failed: ['t/ag-x.test.mjs'],
      before,
      changes,
      suiteTests: SUITE_FIXTURE,
      device,
      fetched: { state: 'run-not-found' },
    }),
    { state: 'not-checked', reason: 'run-not-found', missed: [] },
  );
  assert.deepEqual(
    missReport({ failed: [], before: null, changes, suiteTests: SUITE_FIXTURE, device, fetched }),
    { state: 'not-checked', reason: 'no-pushed-range', missed: [] },
  );
  // Through the row: the before commit's index from its dev push run, the pushed range from the plan.
  const r = ciRowRepo(t, { failing: true });
  for (const [answer, line] of [
    [
      {
        ...fetched,
        value: {
          schema: 'evidence-selector-index/v1',
          commit: r.before,
          runtime: { node: process.version },
          index: beforeIndex,
        },
      },
      new RegExp(
        `^- missed by the pull request selection of ${r.before.slice(0, 12)}\\.\\.${r.head.slice(0, 12)} \\(select\\): \`t/ag-x\\.test\\.mjs\`$`,
        'mu',
      ),
    ],
    [
      { state: 'artifact-missing' },
      /^- missed by the pull request selection: not checked \(artifact-missing\)$/mu,
    ],
  ]) {
    const environment = ciEnvironment(t);
    const asked = [];
    const code = await ciRun({
      root: r.root,
      tests: SUITE_FIXTURE,
      context: fullContext(r.before, r.head, changes),
      environment,
      fetch: (root, { sha }) => {
        asked.push(sha);
        return answer;
      },
      out: () => {},
      concurrency: 2,
    });
    assert.equal(code, 1);
    assert.deepEqual(asked, [r.before]);
    assert.match(readFileSync(environment.GITHUB_STEP_SUMMARY, 'utf8'), line);
  }
});

// The summary line of a whole suite run for `reason`, a literal text.
const fullModeLine = (reason) => new RegExp(`^- mode: full \\(${RegExp.escape(reason)}\\)$`, 'mu');
test('the whole suite line matches its reason literally, whatever characters it has (R8a-4)', () => {
  const reason = String.raw`a.b*c+d?e^f$g{1}h(i)j|k[l]m\n/o-p`;
  const line = (text) => `- mode: select\n- mode: full (${text})\n`;
  assert.match(line(reason), fullModeLine(reason), 'R8a-4: the reason does not match its own line');
  for (const character of '.*+?^$|') {
    const other = reason.replace(character, () => 'X');
    assert.doesNotMatch(line(other), fullModeLine(reason), `R8a-4: ${character} is no literal`);
  }
});

test('the pull request row runs the CI selection from the base index and names the tests it left out (P7③a RED R5)', async (t) => {
  const { ciRun } = await needCi('ciRun', 'R5');
  const r = ciRowRepo(t);
  const prContext = (changes) =>
    JSON.stringify({
      schema: 'knu-agent-ci/v1',
      mode: 'pr',
      base: r.before,
      head: r.head,
      strategy: 'merge-base',
      changes,
    });
  const index = {
    't/ag-v.test.mjs': { wall: 1, exit: 0, reads: { 'other/v.mjs': ['read'] }, closed: true },
    't/ag-x.test.mjs': { wall: 1, exit: 0, reads: { 'lib/a.mjs': ['read'] }, closed: true },
  };
  const answer = (runtime = process.version) => ({
    state: 'fetched',
    runId: 5,
    value: {
      schema: 'evidence-selector-index/v1',
      commit: r.before,
      runtime: { node: runtime },
      index,
    },
  });
  const row = async ({ context, fetched = answer(), status = 0, ...given }) => {
    const environment = ciEnvironment(t);
    const ran = [];
    const asked = [];
    const code = await ciRun({
      root: r.root,
      tests: SUITE_FIXTURE,
      context,
      environment: { ...environment, KNU_AGENT_CI: context, GH_TOKEN: 'token' },
      fetch: (root, { sha }) => {
        asked.push(sha);
        return fetched;
      },
      run: (command, args, options) => {
        ran.push({ args, env: options.env });
        return { status };
      },
      out: () => {},
      ...given,
    });
    return { code, ran, asked, summary: readFileSync(environment.GITHUB_STEP_SUMMARY, 'utf8') };
  };
  const selected = await row({ context: prContext([{ status: 'M', path: 'lib/a.mjs' }]) });
  assert.equal(selected.code, 0);
  assert.deepEqual(selected.asked, [r.before]);
  assert.deepEqual(
    selected.ran.map((call) => call.args),
    [['--test', '--test-concurrency=4', 't/ag-x.test.mjs']],
    'R16-6: as many test files at a time as the dev push run',
  );
  assert.deepEqual(
    (await row({ context: prContext([{ status: 'M', path: 'lib/a.mjs' }]), concurrency: 2 })).ran[0]
      .args,
    ['--test', '--test-concurrency=2', 't/ag-x.test.mjs'],
    'R16-6: the value both runs take',
  );
  // The tests get neither the comparison nor the token.
  assert.equal(selected.ran[0].env.KNU_AGENT_CI, undefined);
  assert.equal(selected.ran[0].env.GH_TOKEN, undefined);
  assert.match(selected.summary, /^- mode: select$/mu);
  assert.match(selected.summary, /^- ran: 1 of 2 tests$/mu);
  assert.match(
    selected.summary,
    /^- excluded: 1 \(closed in the base index, exit 0, read no changed path\)$/mu,
  );
  assert.match(selected.summary, /^ {2}- `t\/ag-v\.test\.mjs`$/mu);
  assert.match(
    selected.summary,
    new RegExp(`^- base index: evidence-selector-index-${r.before} \\(run 5\\)$`, 'mu'),
  );
  assert.equal(
    (await row({ context: prContext([{ status: 'M', path: 'lib/a.mjs' }]), status: 1 })).code,
    1,
  );
  // Whole suite, each with its reason.
  const whole = async (options, reason, fetches = true) => {
    const result = await row(options);
    assert.deepEqual(
      result.ran.map((call) => call.args),
      [['--test', '--test-concurrency=4', ...SUITE_FIXTURE]],
      reason,
    );
    assert.match(result.summary, fullModeLine(reason));
    assert.equal(result.asked.length, fetches ? 1 : 0, reason);
  };
  await whole(
    { context: prContext([{ status: 'M', path: 'scripts/ci/lanes/repo-policy-test-files.mjs' }]) },
    'selection-device-changed: scripts/ci/lanes/repo-policy-test-files.mjs',
    false,
  );
  await whole(
    {
      context: prContext([{ status: 'M', path: 'lib/a.mjs' }]),
      fetched: { state: 'run-not-found' },
    },
    'run-not-found',
  );
  await whole(
    { context: prContext([{ status: 'M', path: 'lib/a.mjs' }]), fetched: answer('v0.0.0') },
    'runtime-changed',
  );
  await whole({ context: prContext(null) }, 'changes-unknown', false);
  await whole({ context: '{' }, 'changes-unknown', false);
});

// OSS-RL P12 R12-1: a run that is still going, a run that ended without the artifact and a failed gh are told apart, and
// the summary line of a plan that fell back to every test says why.
test('fetch tells a run that is still going from an ended one without the artifact and shows what gh said (OSS-RL P12 R12-1)', async (t) => {
  const { fetchIndex, main } = await needCi('fetchIndex', 'R12-1');
  const sha = 'b'.repeat(40);
  const value = { schema: 'evidence-selector-index/v1', commit: sha, index: {} };
  const said = 'no artifact matches any of the names or patterns provided\nTry again';
  // runs: the state "gh run view" gives for each run, or 'index' for a run that has the index.
  const gh = (runs, { view = 0 } = {}) => {
    const calls = [];
    const run = (command, args) => {
      calls.push(args);
      if (args[1] === 'list')
        return {
          status: 0,
          stdout: JSON.stringify(Object.keys(runs).map((id) => ({ databaseId: Number(id) }))),
          stderr: '',
        };
      if (args[1] === 'view')
        return {
          status: view,
          stdout: JSON.stringify({ status: runs[args[2]] }),
          stderr: 'no run',
        };
      if (runs[args[2]] !== 'index') return { status: 1, stdout: '', stderr: said };
      writeFileSync(join(args[args.indexOf('--dir') + 1], `${sha}.json`), JSON.stringify(value));
      return { status: 0, stdout: '', stderr: '' };
    };
    return { run, calls };
  };
  // The repository is given: without it the one of the environment counts, which a CI job sets.
  const fetched = (...given) => {
    const stub = gh(...given);
    const answer = fetchIndex('/repo', { sha, repository: 'o/r', run: stub.run });
    return { ...answer, calls: stub.calls };
  };
  for (const status of ['in_progress', 'queued', 'waiting']) {
    const going = fetched({ 7: status });
    assert.equal(going.state, 'run-in-progress', `R12-1: a run with status ${status}`);
    assert.equal(going.runId, 7, 'R12-1: the run to wait for');
  }
  const ended = fetched({ 7: 'completed' });
  assert.equal(ended.state, 'artifact-missing');
  assert.equal(ended.detail, said.split('\n')[0], 'R12-1: the first line gh gave');
  assert.deepEqual(
    ended.calls.at(-1),
    ['run', 'view', '7', '--json', 'status', '--repo', 'o/r'],
    'R12-1: the state is asked for after the failed download, in the same repository',
  );
  // The state of a run is only asked for when its download failed, and an unanswered question changes nothing.
  assert.deepEqual(
    fetched({ 7: 'index' }).calls.map((args) => args[1]),
    ['list', 'download'],
  );
  assert.equal(fetched({ 7: 'in_progress' }, { view: 1 }).state, 'artifact-missing');
  // With more runs of the commit the one that is still going counts, wherever it is in the list.
  assert.equal(
    fetched({ 7: 'in_progress', 8: 'completed' }).state,
    'run-in-progress',
    'R12-1: first',
  );
  assert.equal(
    fetched({ 7: 'completed', 8: 'in_progress' }).state,
    'run-in-progress',
    'R12-1: last',
  );
  assert.equal(fetched({ 7: 'in_progress', 8: 'index' }).state, 'fetched');
  const failed = (answer) => fetchIndex('/repo', { sha, run: () => answer });
  assert.deepEqual(
    failed({ status: 4, stdout: '', stderr: '\nTo get started, run: gh auth login\nmore\n' }),
    { state: 'gh-failed', detail: 'To get started, run: gh auth login' },
    'R12-1: the first line of a failed list',
  );
  assert.deepEqual(
    failed({ error: new Error('spawn gh ENOENT'), status: null }),
    { state: 'gh-failed', detail: 'spawn gh ENOENT' },
    'R12-1: gh that did not start',
  );

  const r = ciPlanRepo(t);
  const lines = [];
  const command = (answer) =>
    main(['fetch', '--base', 'HEAD'], {
      cwd: r.root,
      out: (line) => lines.push(line),
      error: (line) => lines.push(line),
      fetch: () => answer,
    });
  assert.equal(await command({ state: 'run-in-progress', runId: 7, detail: 'no artifact' }), 1);
  assert.match(
    lines.join('\n'),
    new RegExp(`^evidence-selector fetch ${r.base} failed: run-in-progress: no artifact$`, 'mu'),
    'R12-1: the command names the state and what gh said',
  );
  assert.match(lines.join('\n'), /run 7 has not ended: fetch again when it has/u);
  lines.length = 0;
  assert.equal(await command({ state: 'gh-failed', detail: 'spawn gh ENOENT' }), 1);
  assert.deepEqual(lines, [`evidence-selector fetch ${r.base} failed: gh-failed: spawn gh ENOENT`]);
});

test('the summary line of a plan without the base index says why it is full and that its time is unknown (OSS-RL P12 R12-1)', async (t) => {
  const { main, indexPath } = await needCi('fetchIndex', 'R12-1');
  const r = ciPlanRepo(t);
  const summary = async () => {
    const lines = [];
    const code = await main(['plan', '--base', r.base, '--out', '.artifacts/p.json'], {
      cwd: r.root,
      out: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    assert.equal(code, 0, lines.join('\n'));
    return lines[0];
  };
  rmSync(indexPath(r.root, r.base), { force: true });
  assert.match(
    await summary(),
    /^evidence-selector plan mode=full reason=index-missing local=\d+ gaps=0 estimate=unknown limit=\d+s out=\.artifacts\/p\.json$/u,
    'R12-1: a full plan says why',
  );
});

// The run plan of a change off the agent surface (R15-3): the policy and agent suites are left to the CI of the change.
// The fixture's nx.json names the surface: everything under tool/ and one file. scripts/ci/agents/ is on it by the
// selector's own value.
const SURFACE_PATTERNS = ['{workspaceRoot}/tool/**/*', '{workspaceRoot}/AGENTS.md'];
const SUITE_ROWS = [
  { id: 'governance', tasks: ['ci-tooling:ci:test', 'ci-tooling:ci:format', 'repo-git:ci:test'] },
  { id: 'agent', tasks: ['agent-workflow:ci:test'] },
  { id: 'web', tasks: ['web:ci:test'] },
];
function surfaceRepo(t, { patterns = SURFACE_PATTERNS } = {}) {
  const r = planRepo(t);
  write(r.root, 'nx.json', JSON.stringify({ namedInputs: { agentSurface: patterns } }));
  write(r.root, 'tool/x.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'surface');
  return { root: r.root, base: git(r.root, 'rev-parse', 'HEAD') };
}
function change(r, path, text = '// change\n') {
  write(r.root, path, text);
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', path);
}
async function planOf(
  r,
  { rows = SUITE_ROWS, answer = {}, argv = [], out = '.artifacts/p.json' } = {},
) {
  const { main } = await load();
  const lines = [];
  const print = (line) => lines.push(line);
  let asked = 0;
  const exit = await main(['plan', '--base', r.base, '--out', out, ...argv], {
    cwd: r.root,
    out: print,
    error: print,
    ciPlan: async () => {
      asked += 1;
      if (answer instanceof Error) throw answer;
      return { mode: 'pr', rows, failOpen: null, uncovered: [], ...answer };
    },
  });
  const path = join(r.root, out);
  const plan = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  return { exit, text: lines.join('\n'), plan, asked };
}

test('a change off the agent surface leaves the policy and agent suites to its CI, without the base index (R15-3)', async (t) => {
  const r = surfaceRepo(t);
  change(r, 'apps/web/page.mjs');
  const { exit, text, plan } = await planOf(r);
  assert.equal(exit, 0, text);
  assert.deepEqual([plan.mode, plan.reason], ['select', 'no-agent-surface'], 'R15-3: the plan');
  assert.deepEqual(plan.local, [], 'R15-3: nothing runs locally');
  assert.deepEqual(
    plan.gaps.map(({ check, receiver }) => [check, receiver]),
    [
      ['repo-policy suite: ci-tooling:ci:test, repo-git:ci:test', 'ci'],
      ['agent-workflow suite: agent-workflow:ci:test', 'ci'],
    ],
    'R15-3: one ci row per suite, with its CI targets',
  );
  for (const gap of plan.gaps) {
    assert.deepEqual(Object.keys(gap), ['check', 'reason', 'receiver']);
    // The agent row leaves tests out by its own selection, so the row does not say the whole suite runs.
    assert.match(gap.reason, /runs these targets, and they may run part of the suite only$/u);
  }
  assert.equal(plan.index.state, 'not-read');
  assert.equal(plan.index.matchesBase, false);
  assert.deepEqual(plan.surface, { state: 'read', touched: false });
  assert.deepEqual(plan.unselected, {});
  assert.deepEqual(plan.closedUnaffected, { list: null, tests: [] });
  assert.match(
    text,
    /^evidence-selector plan mode=select reason=no-agent-surface local=0 gaps=2 estimate=unknown limit=480s out=\.artifacts\/p\.json$/u,
  );
  // A suite the CI does not run has no row, and formatting is no suite test.
  const one = await planOf(r, { rows: [SUITE_ROWS[1], SUITE_ROWS[2]] });
  assert.deepEqual(
    one.plan.gaps.map(({ check }) => check),
    ['agent-workflow suite: agent-workflow:ci:test'],
  );
  const none = await planOf(r, { rows: [{ id: 'g', tasks: ['ci-tooling:ci:format'] }] });
  assert.equal(none.exit, 0, none.text);
  assert.deepEqual(none.plan.gaps, []);
});

test('the CI setup and the CI scripts are off the agent surface (R15-3)', async (t) => {
  for (const path of ['.github/workflows/ci.yml', 'scripts/ci/lanes/extra.mjs', 'nx-extra.json']) {
    const r = surfaceRepo(t);
    change(r, path);
    const { exit, text, plan } = await planOf(r);
    assert.equal(exit, 0, text);
    assert.equal(plan.reason, 'no-agent-surface', `R15-3: ${path}`);
  }
});

test('the changed tests and --add stay in the local list off the agent surface (R15-3)', async (t) => {
  const r = surfaceRepo(t);
  change(r, 't/b.test.mjs');
  change(r, 't/new.test.mjs');
  const { exit, text, plan } = await planOf(r, { argv: ['--add', 't/u.test.mjs'] });
  assert.equal(exit, 0, text);
  assert.equal(plan.reason, 'no-agent-surface', 'R15-3: the plan');
  assert.deepEqual(
    plan.local.map(({ test, rules, forced }) => [test, rules, forced]),
    [
      ['t/b.test.mjs', ['R1'], true],
      ['t/new.test.mjs', ['R1'], true],
      ['t/u.test.mjs', [], true],
    ],
  );
  assert.equal(plan.estimate.known, false);
  assert.equal(plan.withinLimit, null);
});

test('off the agent surface a CI plan that does not answer writes no run plan (R15-3)', async (t) => {
  const r = surfaceRepo(t);
  change(r, 'apps/web/page.mjs');
  for (const answer of [{ failOpen: 'nx-failed: spawnSync nx ENOENT' }, new Error('no plan')]) {
    const { exit, text, plan } = await planOf(r, { answer });
    assert.equal(exit, 1, `R15-3: ${text}`);
    assert.equal(plan, null, 'R15-3: no plan is written');
    assert.match(text, /nx-failed|no plan/u);
  }
  // A CI that cannot place a path runs every target, and the plan says so; so does an uncommitted change.
  write(r.root, 'lib/a.mjs', 'export const a = 3;\n');
  const open = await planOf(r, {
    answer: { failOpen: 'uncovered-paths', uncovered: ['apps/web/page.mjs'] },
  });
  assert.equal(open.exit, 0, open.text);
  assert.equal(open.plan.gaps.length, 2);
  assert.deepEqual(
    open.plan.ci.notices.map((notice) => notice.split(':')[0]),
    ['uncovered-paths', 'uncommitted-changes'],
  );
  assert.match(open.text, /^notice uncovered-paths: .*\nnotice uncommitted-changes: 1 /u);
});

test('a refused run plan says that the file at --out is an earlier one (R15-3)', async (t) => {
  const r = surfaceRepo(t);
  change(r, 'apps/web/page.mjs');
  const refused = { answer: { failOpen: 'nx-failed: spawnSync nx ENOENT' } };
  const earlier = /^\.artifacts\/p\.json was there before: it is not the plan of this run$/mu;
  assert.doesNotMatch((await planOf(r, refused)).text, earlier, 'R15-3: no file, no line');
  const written = await planOf(r);
  assert.equal(written.exit, 0, written.text);
  assert.doesNotMatch(written.text, earlier);
  const after = await planOf(r, refused);
  assert.equal(after.exit, 1, after.text);
  assert.match(after.text, /nx-failed/u);
  assert.match(after.text, earlier, 'R15-3: the file of the earlier run is named');
  assert.deepEqual(after.plan, written.plan, 'R15-3: the file is left as it was');
});

test('a surface path with a name Git quotes is on the surface, committed or not (R15-3)', async (t) => {
  const { changesSince, committedPaths } = await load();
  for (const name of ['tool/한글.mjs', 'tool/a"b.mjs']) {
    const committed = surfaceRepo(t);
    change(committed, name);
    const { exit, text, plan } = await planOf(committed);
    assert.equal(exit, 0, text);
    assert.deepEqual(plan.surface, { state: 'read', touched: true }, `R15-3: ${name}`);
    assert.deepEqual(committedPaths(committed.root, committed.base), [name], 'R15-3: committed');
    assert.deepEqual(changesSince(committed.root, committed.base), [{ status: 'A', path: name }]);

    // Tracked at the base and changed in the working tree only.
    const working = { root: committed.root, base: git(committed.root, 'rev-parse', 'HEAD') };
    write(working.root, name, '// again\n');
    assert.deepEqual(changesSince(working.root, working.base), [{ status: 'M', path: name }]);
    assert.deepEqual((await planOf(working)).plan.surface, { state: 'read', touched: true });
  }
});

test('a change on the agent surface, no CI result and the default full keep the rules of the index (R15-3)', async (t) => {
  const { indexPath, runPlan } = await need('runPlan', 'R15-3');
  // Each entry of the surface alone, committed or not, and a file moved off it.
  for (const [name, edit] of [
    ['a directory pattern', (r) => change(r, 'tool/deep/.hidden')],
    ['a file pattern', (r) => change(r, 'AGENTS.md')],
    ['the agent tests', (r) => change(r, 'scripts/ci/agents/common/x.mjs')],
    ['an uncommitted change', (r) => write(r.root, 'tool/x.mjs', '// change\n')],
    ['an untracked file', (r) => write(r.root, 'tool/y.mjs', '// new\n')],
    [
      'a file moved off the surface',
      (r) => {
        git(r.root, 'mv', 'tool/x.mjs', 'lib/x.mjs');
        git(r.root, 'commit', '-qm', 'move');
      },
    ],
    [
      'a commit the working tree takes back',
      (r) => {
        change(r, 'tool/x.mjs');
        write(r.root, 'tool/x.mjs', 'export const x = 1;\n');
      },
    ],
  ]) {
    const r = surfaceRepo(t);
    change(r, 'apps/web/page.mjs');
    edit(r);
    const { exit, text, plan, asked } = await planOf(r);
    assert.equal(exit, 0, `${name}: ${text}`);
    assert.deepEqual([plan.mode, plan.reason], ['full', 'index-missing'], name);
    assert.equal(asked, 0, `${name}: the CI plan is not asked`);
  }
  // With the index: the selection of the read index, as with a surface function that always says yes.
  const r = surfaceRepo(t);
  writeCiIndex(r.root, indexPath(r.root, r.base), r.base, PLAN_REPO_INDEX);
  change(r, 'lib/a.mjs');
  const out = join(r.root, '.artifacts/q.json');
  const { plan: always } = await runPlan(r.root, { base: r.base, out, surface: () => true });
  assert.deepEqual([always.mode, always.reason], ['select', undefined]);
  assert.deepEqual(
    always.local.map(({ test }) => test),
    ['t/a.test.mjs', 't/b.test.mjs'],
  );
  const { plan: without } = await runPlan(r.root, { base: r.base, out, ciSource: 'none' });
  assert.deepEqual(without.local, always.local);
  assert.deepEqual(
    without.gaps.map(({ receiver }) => receiver),
    ['post-run'],
  );
  const { plan: full } = await runPlan(r.root, { base: r.base, out, defaultMode: 'full' });
  assert.deepEqual([full.mode, full.reason], ['full', 'default-full']);
});

test('a surface that cannot be read keeps the rules of the index and says so (R15-3)', async (t) => {
  for (const [name, patterns, says] of [
    ['no list', undefined, /agentSurface/u],
    ['an empty list', [], /agentSurface/u],
    ['a pattern of another shape', ['{workspaceRoot}/tool/*.mjs'], /tool\/\*\.mjs/u],
    ['a named input', ['ciPipeline'], /ciPipeline/u],
  ]) {
    const r = surfaceRepo(t);
    write(r.root, 'nx.json', JSON.stringify({ namedInputs: { agentSurface: patterns } }));
    change(r, 'apps/web/page.mjs');
    const { exit, text, plan } = await planOf(r);
    assert.equal(exit, 0, `${name}: ${text}`);
    assert.equal(plan.reason, 'index-missing', name);
    assert.equal(plan.surface?.state, 'unreadable', `R15-3: ${name}`);
    assert.match(plan.surface.error, says, name);
  }
  // A surface function that gives no answer counts as touched.
  const { runPlan } = await need('runPlan', 'R15-3');
  const r = surfaceRepo(t);
  change(r, 'apps/web/page.mjs');
  const out = join(r.root, '.artifacts/p.json');
  const { plan } = await runPlan(r.root, { base: r.base, out, surface: () => undefined });
  assert.deepEqual(
    [plan.reason, plan.surface],
    ['index-missing', { state: 'read', touched: true }],
  );
});

test('the KNU surface and suite targets are those of nx.json and the policy projects (R15-3)', async () => {
  const { knuAgentSurface } = await need('knuAgentSurface', 'R15-3');
  const { KNU_SUITE_TARGETS } = await load();
  const { agentSurface } = JSON.parse(readFileSync(join(REPO_ROOT, 'nx.json'), 'utf8')).namedInputs;
  for (const pattern of agentSurface) {
    const path = pattern.replace('{workspaceRoot}/', '').replace('/**/*', '/deep/.x');
    assert.equal(knuAgentSurface(REPO_ROOT, ['apps/web/x.ts', path]), true, pattern);
  }
  assert.equal(knuAgentSurface(REPO_ROOT, ['scripts/ci/agents/project.json']), true);
  for (const path of [
    '.github/workflows/ci.yml',
    'scripts/ci/lanes/ci-plan.mjs',
    'scripts/ci/agents-extra.mjs',
    'scripts/agents-extra.mjs',
    'docs/development/agent-workflows-extra.md',
    'docs/development/github/collaboration.md',
    'apps/web/AGENTS.md',
    'nx.json',
  ])
    assert.equal(knuAgentSurface(REPO_ROOT, [path]), false, path);
  assert.equal(knuAgentSurface(REPO_ROOT, []), false);
  // Each CI target that runs a policy suite, by the suite its command names, in the projects above the policy tests.
  const { discoverScriptTests } = await import('../../lanes/repo-policy-test-files.mjs');
  const above = (path) => (path === '.' ? [] : [path, ...above(dirname(path))]);
  const targets = {};
  for (const directory of new Set(
    discoverScriptTests(REPO_ROOT).flatMap((path) => above(dirname(path))),
  )) {
    const file = join(REPO_ROOT, directory, 'project.json');
    if (!existsSync(file)) continue;
    const project = JSON.parse(readFileSync(file, 'utf8'));
    for (const [name, { options }] of Object.entries(project.targets ?? {})) {
      const suite = /run-repo-policy\.mjs --suite (\S+)/u.exec(options?.command ?? '')?.[1];
      if (suite) (targets[suite] ??= []).push(`${project.name}:${name}`);
    }
  }
  const sorted = (map) =>
    Object.fromEntries(Object.entries(map).map(([suite, names]) => [suite, [...names].sort()]));
  assert.deepEqual(sorted(KNU_SUITE_TARGETS), sorted(targets));
});

// The rule for a listing (R15-4): a test that listed a directory saw the names right under it, so only a name that comes
// or goes changes what it read. top lists lib, deep lists lib/deep, tree listed lib with everything below it, and old has
// no mark (an index from before the mark), so tree and old keep the rule of every directory above the path.
const LIST_INDEX = {
  't/deep.test.mjs': { reads: { 'lib/deep': ['list'] }, recursiveLists: [], closed: true },
  't/old.test.mjs': { reads: { lib: ['list'] }, closed: true },
  't/top.test.mjs': { reads: { lib: ['list'], other: ['list'] }, recursiveLists: [], closed: true },
  't/tree.test.mjs': {
    reads: { lib: ['list'], other: ['list'] },
    recursiveLists: ['lib'],
    closed: true,
  },
};
const WIDE = ['t/old.test.mjs', 't/tree.test.mjs'];
// Each case: its name, the added (A), deleted (D) and modified (M) paths, the files the change leaves as they were and
// the tests the rule takes.
const LIST_CASES = [
  ['a file added deep down', { A: ['lib/deep/sub/new.mjs'] }, ['lib/deep/sub/x.mjs'], WIDE],
  [
    'a file added right under a listed directory',
    { A: ['lib/deep/new.mjs'] },
    ['lib/deep/x.mjs'],
    ['t/deep.test.mjs', ...WIDE],
  ],
  [
    'a new directory with the file two levels down',
    { A: ['lib/fresh/deep/new.mjs'] },
    ['lib/deep/x.mjs'],
    ['t/old.test.mjs', 't/top.test.mjs', 't/tree.test.mjs'],
  ],
  [
    'a directory that loses its last file',
    { D: ['lib/gone/deep/x.mjs'] },
    ['lib/deep/x.mjs'],
    ['t/old.test.mjs', 't/top.test.mjs', 't/tree.test.mjs'],
  ],
  [
    'a directory that keeps another file',
    { D: ['lib/deep/sub/x.mjs'] },
    ['lib/deep/sub/y.mjs'],
    WIDE,
  ],
  [
    'a file deleted right under a listed directory',
    { D: ['lib/x.mjs'] },
    ['lib/y.mjs'],
    ['t/old.test.mjs', 't/top.test.mjs', 't/tree.test.mjs'],
  ],
  [
    'a directory whose files are all new',
    { D: ['lib/swap/old.mjs'], A: ['lib/swap/new.mjs'] },
    ['lib/deep/x.mjs'],
    ['t/old.test.mjs', 't/top.test.mjs', 't/tree.test.mjs'],
  ],
  [
    'a file that becomes a directory',
    { D: ['lib/deep/x'], A: ['lib/deep/x/y.mjs'] },
    ['lib/deep/z.mjs'],
    ['t/deep.test.mjs', ...WIDE],
  ],
  [
    'a directory beside one whose name starts the same',
    { A: ['lib/deep/new/x.mjs'] },
    ['lib/deep/newer/x.mjs'],
    ['t/deep.test.mjs', ...WIDE],
  ],
  [
    'a file added deep down beside a modified one',
    { A: ['lib/deep/sub/new.mjs'], M: ['lib/deep/sub/x.mjs'] },
    ['lib/deep/x.mjs'],
    WIDE,
  ],
  ['a modified file', { M: ['lib/x.mjs', 'lib/deep/x.mjs'] }, ['lib/y.mjs'], []],
];

test('a listing is reached when a name right under it comes or goes, a recursive or unmarked one by any path below (R15-4)', async () => {
  const { ciSelection, selectTests } = await load();
  const heads = Object.keys(LIST_INDEX);
  for (const [name, by, kept, expected] of LIST_CASES) {
    const changes = Object.entries(by).flatMap(([status, paths]) =>
      paths.map((path) => ({ status, path })),
    );
    const headPaths = [...kept, ...(by.A ?? []), ...(by.M ?? [])];
    const { tests } = selectTests(LIST_INDEX, changes, heads, { headPaths });
    assert.deepEqual(
      tests.map(({ test }) => test),
      [...expected].sort(),
      `R15-4: ${name}`,
    );
    for (const { test, rules } of tests) assert.deepEqual(rules, ['R3'], `${name}: ${test}`);
    // The CI selection follows the same rule.
    const entries = Object.fromEntries(
      Object.entries(LIST_INDEX).map(([test, entry]) => [test, { ...entry, exit: 0 }]),
    );
    const device = { files: [], prefixes: [] };
    const selection = ciSelection({ entries, changes, suiteTests: heads, device, headPaths });
    assert.deepEqual(selection.run, [...expected].sort(), `R15-4: ${name}: CI`);
  }
  // Without the head's files a new name cannot be told from an old one: every directory above the path, as before.
  const added = [{ status: 'A', path: 'lib/deep/sub/new.mjs' }];
  for (const options of [undefined, {}, { headPaths: null }])
    assert.deepEqual(
      selectTests(LIST_INDEX, added, heads, options).tests.map(({ test }) => test),
      heads,
    );
});

// A directory that comes or goes (R18-1): dir asked only whether lib/deep is there, file the same of one file, copied
// copied the directory, listed listed its parent and listed-file tried to list a path that is a file.
const EXISTS_INDEX = {
  't/copied.test.mjs': { reads: { 'lib/deep': ['copy'] }, recursiveLists: [], closed: true },
  't/dir.test.mjs': { reads: { 'lib/deep': ['exists'] }, recursiveLists: [], closed: true },
  't/file.test.mjs': { reads: { 'lib/deep/x.mjs': ['exists'] }, recursiveLists: [], closed: true },
  't/listed-file.test.mjs': {
    reads: { 'lib/deep/x.mjs': ['list'] },
    recursiveLists: [],
    closed: true,
  },
  't/listed.test.mjs': { reads: { lib: ['list'] }, recursiveLists: [], closed: true },
};
const DIRECTORY_MOVES = {
  't/copied.test.mjs': ['R2'],
  't/dir.test.mjs': ['R3'],
  't/file.test.mjs': ['R2'],
  't/listed.test.mjs': ['R3'],
};
const DIRECTORY_STAYS = { 't/copied.test.mjs': ['R2'], 't/file.test.mjs': ['R2'] };
// Each case: its name, the changes, the files the change leaves as they were and the rules of each test it takes.
const EXISTS_CASES = [
  [
    'a directory that goes while its parent stays',
    { D: ['lib/deep/x.mjs'] },
    ['lib/y.mjs'],
    DIRECTORY_MOVES,
  ],
  ['a directory that comes', { A: ['lib/deep/x.mjs'] }, ['lib/y.mjs'], DIRECTORY_MOVES],
  [
    'a directory that goes with a file further down',
    { D: ['lib/deep/sub/z.mjs'] },
    ['lib/y.mjs'],
    { 't/copied.test.mjs': ['R2'], 't/dir.test.mjs': ['R3'], 't/listed.test.mjs': ['R3'] },
  ],
  [
    'a directory that loses one of its files',
    { D: ['lib/deep/x.mjs'] },
    ['lib/deep/z.mjs'],
    DIRECTORY_STAYS,
  ],
  [
    'a directory that gains one more file',
    { A: ['lib/deep/x.mjs'] },
    ['lib/deep/z.mjs'],
    DIRECTORY_STAYS,
  ],
  ['a modified file', { M: ['lib/deep/x.mjs'] }, ['lib/y.mjs'], DIRECTORY_STAYS],
];

test('a test that asked only whether a directory is there is taken when the directory comes or goes (R18-1)', async () => {
  const { ciSelection, selectTests } = await load();
  const heads = Object.keys(EXISTS_INDEX);
  const taken = ({ tests }) => Object.fromEntries(tests.map(({ test, rules }) => [test, rules]));
  const entries = Object.fromEntries(
    Object.entries(EXISTS_INDEX).map(([test, entry]) => [test, { ...entry, exit: 0 }]),
  );
  const device = { files: [], prefixes: [] };
  const answers = {};
  const ci = {};
  for (const [name, by, kept] of EXISTS_CASES) {
    const changes = Object.entries(by).flatMap(([status, paths]) =>
      paths.map((path) => ({ status, path })),
    );
    const headPaths = [...kept, ...(by.A ?? []), ...(by.M ?? [])];
    answers[name] = taken(selectTests(EXISTS_INDEX, changes, heads, { headPaths }));
    ci[name] = ciSelection({ entries, changes, suiteTests: heads, device, headPaths }).run;
  }
  const expected = Object.fromEntries(EXISTS_CASES.map(([name, , , rules]) => [name, rules]));
  assert.deepEqual(answers, expected, 'R18-1: the rules of each test');
  assert.deepEqual(
    ci,
    Object.fromEntries(Object.entries(expected).map(([name, rules]) => [name, Object.keys(rules)])),
    'R18-1: the CI selection follows the same rule',
  );
  const gone = [{ status: 'D', path: 'lib/deep/x.mjs' }];
  // The question whether the directory is there reads no file of it: the path stays a gap candidate.
  const dir = { 't/dir.test.mjs': EXISTS_INDEX['t/dir.test.mjs'] };
  assert.deepEqual(selectTests(dir, gone, Object.keys(dir), { headPaths: ['lib/y.mjs'] }).unread, [
    'lib/deep/x.mjs',
  ]);
  // Without the head's files nobody knows whether the directory went: the answer from before.
  assert.deepEqual(taken(selectTests(EXISTS_INDEX, gone, heads)), {
    ...DIRECTORY_STAYS,
    't/listed.test.mjs': ['R3'],
  });
});

test('the index keeps which listings were recursive when the trace says so (R15-4)', async () => {
  const { indexEntry } = await load();
  const trace = {
    reads: [{ path: 'lib', kinds: ['list'] }],
    recursiveLists: ['lib'],
    unobserved: [],
    nonNodeSpawns: 0,
    closedSpawns: 0,
  };
  const entry = (value) => indexEntry({ wall: 1, exit: 0, trace: value, log: null });
  assert.deepEqual(entry(trace).recursiveLists, ['lib'], 'R15-4: the mark of the trace');
  assert.deepEqual(entry({ ...trace, recursiveLists: [] }).recursiveLists, []);
  const { recursiveLists, ...unmarked } = trace;
  assert.ok(recursiveLists);
  assert.equal('recursiveLists' in entry(unmarked), false, 'a trace without the mark');
});

test('the files after a change are those of the commit without the deleted and with the added (R15-4)', async (t) => {
  const { pathsAfter } = await need('pathsAfter', 'R15-4');
  const r = planRepo(t);
  const before = pathsAfter(r.root, r.base, []);
  const files = readdirSync(r.root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(r.root, join(entry.parentPath, entry.name)))
    .filter((path) => !path.startsWith('.git/'));
  assert.deepEqual(before, files.sort());
  const after = pathsAfter(r.root, r.base, [
    { status: 'A', path: 'lib/한글.mjs' },
    { status: 'A', path: 'lib/a.mjs' },
    { status: 'D', path: 'lib/a.mjs' },
    { status: 'D', path: 'apps/web/page.mjs' },
    { status: 'M', path: 't/a.test.mjs' },
  ]);
  assert.deepEqual(
    after,
    [...before.filter((path) => path !== 'apps/web/page.mjs'), 'lib/한글.mjs'].sort(),
  );
  assert.equal(pathsAfter(r.root, 'e'.repeat(40), []), null, 'a commit that is not there');
});

test('the dev push row reports a miss by the listing rule of the pushed range (R15-4)', async (t) => {
  const { ciRun } = await need('pathsAfter', 'R15-4');
  const r = ciRowRepo(t, { failing: true });
  write(r.root, 'lib/deep/new.mjs', 'export const n = 1;\n');
  write(r.root, 'lib/deep/x.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'deep');
  const head = git(r.root, 'rev-parse', 'HEAD');
  const entry = { wall: 1, exit: 0, reads: { lib: ['list'] }, recursiveLists: [], closed: true };
  const environment = ciEnvironment(t);
  await ciRun({
    root: r.root,
    tests: SUITE_FIXTURE,
    context: fullContext(r.before, head, [{ status: 'A', path: 'lib/deep/new.mjs' }]),
    environment,
    fetch: () => ({
      state: 'fetched',
      runId: 1,
      value: {
        index: { 't/ag-v.test.mjs': entry, 't/ag-x.test.mjs': entry },
        runtime: { node: process.version },
      },
    }),
    out: () => {},
    concurrency: 2,
  });
  assert.match(
    readFileSync(environment.GITHUB_STEP_SUMMARY, 'utf8'),
    /^- missed by the pull request selection of .* \(select\): `t\/ag-x\.test\.mjs`$/mu,
    'R15-4: lib keeps its names, so the selection leaves t/ag-x out',
  );
});

test('the run plan, the shadow record and the CI row pass the head files to the listing rule (R15-4)', async (t) => {
  const { ciRun, indexPath, missReport, pathsAfter, runPlan, shadowRecord } = await need(
    'pathsAfter',
    'R15-4',
  );
  const r = planRepo(t);
  write(r.root, 'lib/deep/x.mjs', 'export const x = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'deep');
  const base = git(r.root, 'rev-parse', 'HEAD');
  const entry = { wall: 1, exit: 0, reads: { lib: ['list'] }, recursiveLists: [], closed: true };
  const index = { 't/a.test.mjs': entry, 't/ag-v.test.mjs': entry };
  writeCiIndex(r.root, indexPath(r.root, base), base, index);
  const chosen = async () => {
    const out = join(r.root, '.artifacts/p.json');
    const { plan } = await runPlan(r.root, { base, out, surface: () => true });
    const shadow = await shadowRecord(r.root, {
      basis: base,
      reviewIds: ['r'],
      round: 1,
      evidence: EVIDENCE,
    });
    return {
      local: plan.local.map(({ test }) => test),
      closed: plan.closedUnaffected.tests,
      shadow: shadow.selection.selected.map(({ test }) => test),
    };
  };
  const row = async (changes) => {
    const ran = [];
    const context = JSON.stringify({
      schema: 'knu-agent-ci/v1',
      mode: 'pr',
      base,
      head: git(r.root, 'rev-parse', 'HEAD'),
      strategy: 'merge-base',
      changes,
    });
    const fetched = {
      state: 'fetched',
      runId: 1,
      value: { index, runtime: { node: process.version } },
    };
    await ciRun({
      root: r.root,
      tests: ['t/ag-v.test.mjs'],
      context,
      environment: ciEnvironment(t),
      fetch: () => fetched,
      run: (command, args) => {
        ran.push(...args.filter((arg) => !arg.startsWith('--')));
        return { status: 0 };
      },
      out: () => {},
    });
    const { missed } = missReport({
      failed: ['t/ag-v.test.mjs'],
      before: base,
      changes,
      suiteTests: ['t/ag-v.test.mjs'],
      device: { files: [], prefixes: [] },
      fetched,
      runtime: process.version,
      headPaths: pathsAfter(r.root, 'HEAD', []),
    });
    return { ran, missed };
  };
  const without = { local: [], closed: ['t/ag-v.test.mjs'], shadow: [] };
  // An untracked file and then its commit deep under the listing reach neither test.
  write(r.root, 'lib/deep/new.mjs', 'export const n = 1;\n');
  assert.deepEqual(await chosen(), without, 'R15-4: untracked');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'new');
  assert.deepEqual(await chosen(), without, 'R15-4: committed');
  assert.deepEqual(await row([{ status: 'A', path: 'lib/deep/new.mjs' }]), {
    ran: [],
    missed: ['t/ag-v.test.mjs'],
  });
  // A new directory right under it reaches both.
  write(r.root, 'lib/fresh/y.mjs', 'export const y = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'fresh');
  assert.deepEqual(await chosen(), {
    local: ['t/a.test.mjs', 't/ag-v.test.mjs'],
    closed: [],
    shadow: ['t/a.test.mjs', 't/ag-v.test.mjs'],
  });
  assert.deepEqual(
    await row([
      { status: 'A', path: 'lib/deep/new.mjs' },
      { status: 'A', path: 'lib/fresh/y.mjs' },
    ]),
    { ran: ['t/ag-v.test.mjs'], missed: [] },
  );
});
