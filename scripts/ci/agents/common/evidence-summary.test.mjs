import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// OSS-RL P7 (plan 3.8): the evidence summary a reviewer reads before the raw runner outputs. The module is loaded in
// each test so a missing module fails each test with its RED name.
async function load(red) {
  try {
    return await import('../../../agents/common/evidence-summary.mjs');
  } catch {
    return assert.fail(`${red}: scripts/agents/common/evidence-summary.mjs is not there`);
  }
}
const sha256 = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { encoding: 'utf8' },
  ).trim();
function repo(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'evidence-summary-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q');
  writeFileSync(join(root, '.gitignore'), 'cov/\n.artifacts/\n');
  writeFileSync(join(root, 'lib.mjs'), 'export const base = 1;\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  return { root, base: git(root, 'rev-parse', 'HEAD') };
}

// RED 4 fixture: of two changed functions the test calls one. The other one starts at column 0 and ends with its own
// closing brace line, so both ends of a V8 range meet a line boundary (the range → line conversion boundaries).
const CHANGED_MODULE = `export const base = 1;
export function used(value) {
  const doubled = value * 2;
  return doubled + 1;
}
function unused(value) {
  const tripled = value * 3;
  return tripled - 1;
}
export const keep = typeof unused;
`;
// Lines of a fixture file, not imports of this test (the agent workflow suite scans this file's import closure).
const CALLING_TEST = [
  "import assert from 'node:assert/strict';",
  "import test from 'node:test';",
  "import { used } from './lib.mjs';",
  "test('used', () => assert.equal(used(1), 3));",
  '',
].join('\n');
function coverageRun(t) {
  const r = repo(t);
  writeFileSync(join(r.root, 'lib.mjs'), CHANGED_MODULE);
  writeFileSync(join(r.root, 'lib.test.mjs'), CALLING_TEST);
  // The outer test runner's context would make the inner run report to it instead of running on its own.
  const environment = { ...process.env };
  delete environment.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, ['--test', 'lib.test.mjs'], {
    cwd: r.root,
    env: { ...environment, NODE_V8_COVERAGE: join(r.root, 'cov') },
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  return r;
}

test('changed-line coverage counts the covered lines and names the uncovered ranges (OSS-RL P7 RED 4)', async (t) => {
  const { changedLineCoverage } = await load('P7 RED 4');
  const r = coverageRun(t);
  const coverage = changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov'] });
  assert.equal(coverage.status, 'measured', `P7 RED 4: ${JSON.stringify(coverage)}`);
  assert.equal(coverage.basis, r.base);
  const row = coverage.files.find((file) => file.path === 'lib.mjs');
  // Lines 2-10 changed; the uncalled function, from its declaration line to its closing brace, is not covered.
  assert.deepEqual(row, {
    path: 'lib.mjs',
    changed: 9,
    covered: 5,
    uncovered: [[6, 9]],
    status: 'measured',
  });
  // The untracked test file is a changed file too, every line of it run.
  assert.deepEqual(
    coverage.files.find((file) => file.path === 'lib.test.mjs'),
    {
      path: 'lib.test.mjs',
      changed: 4,
      covered: 4,
      uncovered: [],
      status: 'measured',
    },
  );
});

test('coverage without a coverage output, a basis commit, a loaded file or a provider is a row, not a failure (OSS-RL P7 RED 4)', async (t) => {
  const { changedLineCoverage } = await load('P7 RED 4');
  const r = coverageRun(t);
  // No record gives a coverageDir: one "coverage none" row.
  assert.deepEqual(changedLineCoverage(r.root, { basis: r.base, coverageDirs: [] }), {
    provider: 'node-v8',
    basis: r.base,
    status: 'none',
    reason: 'no runner record gives a coverageDir',
    files: [],
  });
  // A plan reference names no commit, so the changed lines are not known.
  assert.equal(
    changedLineCoverage(r.root, { basis: 'plan:p7/review', coverageDirs: ['cov'] }).status,
    'none',
  );
  // A changed file no run loaded is unknown; a language without a provider is named as such.
  writeFileSync(join(r.root, 'other.mjs'), 'export const other = 2;\n');
  writeFileSync(join(r.root, 'tool.py'), 'print(1)\nprint(2)\n');
  const files = changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov'] }).files;
  assert.deepEqual(
    files.find((file) => file.path === 'other.mjs'),
    {
      path: 'other.mjs',
      changed: 1,
      status: 'unknown',
    },
  );
  assert.deepEqual(
    files.find((file) => file.path === 'tool.py'),
    {
      path: 'tool.py',
      changed: 2,
      status: 'no-provider',
    },
  );
});

const FAILING_NODE_LOG = [
  'header line',
  '✔ keeps the value (1.2ms)',
  '✖ breaks the value (2.5ms)',
  'ℹ tests 2',
  'ℹ pass 1',
  'ℹ fail 1',
  '',
  '✖ failing tests:',
  '',
  'test at scripts/ci/sample.test.mjs:12:1',
  '✖ breaks the value (2.5ms)',
  '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
  '',
  'exit=1',
].join('\n');
const FAILING_VITEST_LOG = [
  ' FAIL  src/a.test.ts > group > adds',
  'AssertionError: expected 3 to be 4',
  ' ❯ src/a.test.ts:4:5',
  '⎯⎯⎯⎯',
  ' Test Files  1 failed (1)',
  '      Tests  1 failed | 2 passed (3)',
].join('\n');

test('a log gives its test, pass and fail counts and failed tests, and any other text is an unknown format (OSS-RL P7 RED 1)', async () => {
  const { logResults } = await load('P7 RED 1');
  assert.deepEqual(logResults(FAILING_NODE_LOG), {
    format: 'node-test',
    tests: 2,
    pass: 1,
    fail: 1,
    failed: [
      {
        name: 'breaks the value',
        file: 'scripts/ci/sample.test.mjs',
        firstLine: 'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
      },
    ],
    failedListed: 1,
  });
  assert.deepEqual(logResults(FAILING_VITEST_LOG), {
    format: 'vitest',
    tests: 3,
    pass: 2,
    fail: 1,
    failed: [
      {
        name: 'group > adds',
        file: 'src/a.test.ts',
        firstLine: 'AssertionError: expected 3 to be 4',
      },
    ],
    failedListed: 1,
  });
  // Counts from several runs in one log add up.
  assert.deepEqual(
    (({ tests, pass, fail }) => ({ tests, pass, fail }))(
      logResults('ℹ tests 3\nℹ pass 3\nℹ fail 0\nℹ tests 2\nℹ pass 1\nℹ fail 1\n'),
    ),
    { tests: 5, pass: 4, fail: 1 },
  );
  assert.deepEqual(logResults('built 3 files\nexit=0\n'), { format: 'unknown' });
});

test('runner evidence gaps need a check, a reason and a receiver (OSS-RL P7 RED 3)', async () => {
  const { runnerGapIssues, GAP_REASON_MISSING } = await load('P7 RED 3');
  assert.equal(GAP_REASON_MISSING, 'runner-gap-reason-missing');
  const gap = {
    check: 'pnpm test:repo-policy',
    reason: 'the CI runs the full suite',
    receiver: 'ci',
  };
  assert.deepEqual(runnerGapIssues(undefined), []);
  assert.deepEqual(
    runnerGapIssues([
      gap,
      { ...gap, receiver: 'post-run' },
      { ...gap, receiver: 'post-merge' },
      { ...gap, receiver: 'none' },
    ]),
    [],
    'R8b-4: post-merge is a receiver',
  );
  for (const reason of ['', '  ', undefined])
    assert.ok(
      runnerGapIssues([{ ...gap, reason }]).some((issue) => issue.includes(GAP_REASON_MISSING)),
      `reason ${JSON.stringify(reason)}`,
    );
  assert.deepEqual(runnerGapIssues([{ ...gap, receiver: 'later' }]), [
    'gaps[0].receiver is one of ci, post-run, post-merge, none',
  ]);
  assert.deepEqual(runnerGapIssues([{ ...gap, note: 'x' }]), [
    'gaps[0] fields are check, reason, receiver',
  ]);
  assert.deepEqual(runnerGapIssues({ check: 'x' }), [
    'gaps must be a list of { check, reason, receiver }',
  ]);
});

test('the summary lists each record with its outputs, the counts, the gaps and the coverage (OSS-RL P7 RED 1)', async (t) => {
  const { evidenceSummary } = await load('P7 RED 1');
  const r = repo(t);
  mkdirSync(join(r.root, '.artifacts/run'), { recursive: true });
  writeFileSync(join(r.root, '.artifacts/run/failing.log'), FAILING_NODE_LOG);
  writeFileSync(join(r.root, '.artifacts/run/plain.log'), 'built 3 files\nexit=0\n');
  const gaps = [{ check: 'pnpm check', reason: 'the CI runs it', receiver: 'ci' }];
  const summary = evidenceSummary(r.root, {
    evidence: {
      runner: 'lead-runner',
      gaps,
      records: [
        {
          command: 'node --test scripts/ci/sample.test.mjs',
          label: 'before the fix',
          purpose: 'red',
          expectedExit: 1,
          exit: 1,
          outputPaths: ['.artifacts/run/failing.log'],
        },
        {
          command: 'node scripts/build.mjs',
          exit: 0,
          carriedFrom: 'abcd1234-0123abcd',
          outputPaths: ['.artifacts/run/plain.log', '.artifacts/run/missing.log'],
        },
      ],
    },
    basis: r.base,
    name: (record) => (record.label ? `${record.command} (${record.label})` : record.command),
  });
  assert.equal(summary.schema, 'review-evidence-summary/v1');
  assert.equal(summary.runner, 'lead-runner');
  assert.deepEqual(summary.counts, { records: 2, exitNotZero: 1 });
  assert.deepEqual(summary.gaps, gaps);
  assert.deepEqual(summary.records[0], {
    index: 1,
    name: 'node --test scripts/ci/sample.test.mjs (before the fix)',
    command: 'node --test scripts/ci/sample.test.mjs',
    exit: 1,
    red: { expectedExit: 1 },
    outputs: [
      {
        path: '.artifacts/run/failing.log',
        digest: sha256(FAILING_NODE_LOG),
        format: 'node-test',
        tests: 2,
        pass: 1,
        fail: 1,
        failed: [
          {
            name: 'breaks the value',
            file: 'scripts/ci/sample.test.mjs',
            firstLine: 'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
          },
        ],
        failedListed: 1,
      },
    ],
  });
  assert.deepEqual(summary.records[1], {
    index: 2,
    name: 'node scripts/build.mjs',
    command: 'node scripts/build.mjs',
    exit: 0,
    carriedFrom: 'abcd1234-0123abcd',
    outputs: [
      {
        path: '.artifacts/run/plain.log',
        digest: sha256('built 3 files\nexit=0\n'),
        format: 'unknown',
      },
      { path: '.artifacts/run/missing.log', missing: true },
    ],
  });
  assert.equal(summary.coverage.status, 'none');
});

// OSS-RL P12 R12-2: a ci row may name the CI plan targets that run its check. The compared fields stay the three above.
test('a ci gaps row may carry targets, a list of at least one CI target name (OSS-RL P12 R12-2)', async () => {
  const { GAP_FIELDS, runnerGapIssues } = await load('R12-2');
  const gap = { check: 'web unit', reason: 'the CI runs it', receiver: 'ci' };
  assert.deepEqual(
    runnerGapIssues([{ ...gap, targets: ['web:ci:test', 'web:ci:check'] }]),
    [],
    'R12-2: a ci row takes targets',
  );
  assert.deepEqual(GAP_FIELDS, ['check', 'reason', 'receiver']);
  for (const targets of [[], 'web:ci:test', null, ['web'], ['web:'], ['web:ci test'], [3], ['']])
    assert.deepEqual(
      runnerGapIssues([{ ...gap, targets }]),
      ['gaps[0].targets is a list of at least one CI plan target, each `<project>:<target>`'],
      `R12-2: targets ${JSON.stringify(targets)}`,
    );
  // On a row of another receiver it is the unknown field it was before.
  for (const receiver of ['post-run', 'post-merge', 'none'])
    assert.deepEqual(runnerGapIssues([{ ...gap, receiver, targets: ['web:ci:test'] }]), [
      'gaps[0] fields are check, reason, receiver',
    ]);
});

test('the summary shows the targets of a gaps row that has them (OSS-RL P12 R12-2)', async (t) => {
  const { evidenceSummary } = await load('R12-2');
  const r = repo(t);
  const gap = { check: 'web unit', reason: 'the CI runs it', receiver: 'ci' };
  const gaps = [{ ...gap, targets: ['web:ci:test'] }, gap];
  const summary = evidenceSummary(r.root, {
    evidence: { runner: 'lead-runner', gaps, records: [] },
    basis: r.base,
    name: (record) => record.command,
  });
  assert.deepEqual(summary.gaps, gaps, 'R12-2: the summary shows the targets');
});

// The edges of each part above, one assertion per way the part could go wrong.
test('gap rows that are not objects are each named (OSS-RL P7 RED 3)', async () => {
  const { runnerGapIssues } = await load('P7 RED 3');
  assert.deepEqual(runnerGapIssues([null, ['pnpm check'], 'pnpm check']), [
    'gaps[0] must be { check, reason, receiver }',
    'gaps[1] must be { check, reason, receiver }',
    'gaps[2] must be { check, reason, receiver }',
  ]);
});

test('failed node tests are read after the failing-tests line, each with its first non-blank detail line (OSS-RL P7 RED 1)', async () => {
  const { logResults } = await load('P7 RED 1');
  const log = [
    'ℹ tests 3',
    'ℹ pass 1',
    'ℹ fail 2',
    '✖ listed before the failing-tests line (1ms)',
    '✖ failing tests:',
    '',
    'test at a.test.mjs:3:1',
    '✖ first (1ms)',
    '',
    '  Error: first detail',
    'test at b.test.mjs:9:1',
    '✖ last (1ms)',
  ].join('\n');
  assert.deepEqual(logResults(log).failed, [
    { name: 'first', file: 'a.test.mjs', firstLine: 'Error: first detail' },
    { name: 'last', file: 'b.test.mjs', firstLine: null },
  ]);
});

test('a Vitest log is read from any line, with the test total or the failed and passed counts (OSS-RL P7 RED 1)', async () => {
  const { logResults } = await load('P7 RED 1');
  const log = [
    ' RUN  v3.2.4 /repo',
    '',
    ' FAIL  src/a.test.ts > adds',
    '',
    ' ❯ src/a.test.ts:4:5',
    'AssertionError: expected 3 to be 4',
    '⎯⎯⎯⎯',
    '      Tests  1 failed | 2 passed',
  ].join('\n');
  assert.deepEqual(logResults(log), {
    format: 'vitest',
    tests: 3,
    pass: 2,
    fail: 1,
    failed: [
      { name: 'adds', file: 'src/a.test.ts', firstLine: 'AssertionError: expected 3 to be 4' },
    ],
    failedListed: 1,
  });
  // The summary line alone, as the first line of the log.
  assert.deepEqual(logResults('      Tests  2 passed (2)'), {
    format: 'vitest',
    tests: 2,
    pass: 2,
    fail: 0,
    failed: [],
    failedListed: 0,
  });
});

test('the summary counts every record whose exit is not 0 (OSS-RL P7 RED 1)', async (t) => {
  const { evidenceSummary } = await load('P7 RED 1');
  const r = repo(t);
  const summary = evidenceSummary(r.root, {
    evidence: {
      runner: 'lead-runner',
      records: [1, 2, 0].map((exit) => ({
        command: `node scripts/check.mjs ${exit}`,
        exit,
        outputPaths: [`.artifacts/run/${exit}.log`],
      })),
    },
    basis: r.base,
    name: (record) => record.command,
  });
  assert.deepEqual(summary.counts, { records: 3, exitNotZero: 2 });
});

test('a basis that is not text names no commit (OSS-RL P7 RED 4)', async (t) => {
  const { basisCommit } = await load('P7 RED 4');
  const r = repo(t);
  assert.equal(basisCommit(r.root, r.base), r.base);
  for (const basis of [undefined, 7, '', '-x']) assert.equal(basisCommit(r.root, basis), null);
});

test('changed lines are the added and changed code lines, untracked code files whole (OSS-RL P7 RED 4)', async (t) => {
  const { changedLines } = await load('P7 RED 4');
  const r = repo(t);
  writeFileSync(
    join(r.root, 'mid.mjs'),
    'export const a = 1;\nexport const b = 1;\nexport const c = 1;\n',
  );
  writeFileSync(join(r.root, 'cut.mjs'), 'export const x = 1;\nexport const y = 1;\n');
  writeFileSync(join(r.root, 'README.md'), '# base\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'more');
  const base = git(r.root, 'rev-parse', 'HEAD');
  // One line changed in the middle, one line removed, a document changed, an untracked link before an untracked file.
  writeFileSync(
    join(r.root, 'mid.mjs'),
    'export const a = 1;\nexport const b = 2;\nexport const c = 1;\n',
  );
  writeFileSync(join(r.root, 'cut.mjs'), 'export const x = 1;\n');
  writeFileSync(join(r.root, 'README.md'), '# changed\n');
  symlinkSync('mid.mjs', join(r.root, 'aa-link.mjs'));
  writeFileSync(join(r.root, 'new.mjs'), 'export const n = 1;\nexport const m = 2;\n');
  assert.deepEqual(
    [...changedLines(r.root, base)],
    [
      ['mid.mjs', [2]],
      ['new.mjs', [1, 2]],
    ],
  );
});

test('a line extent runs from the first to the last non-blank character, and a blank line has none (OSS-RL P7 RED 4)', async () => {
  const { lineExtents } = await load('P7 RED 4');
  assert.deepEqual(lineExtents('a\n  b c  \n   \n'), [[0, 0], [4, 6], null, null]);
});

test('a line takes the count of the innermost range that holds it, an end offset not included (OSS-RL P7 RED 4)', async () => {
  const { lineCount } = await load('P7 RED 4');
  const extents = [[0, 4]];
  const range = (startOffset, endOffset, count) => ({ startOffset, endOffset, count });
  // A range ending at the line's last character does not hold it.
  assert.equal(lineCount(extents, [range(0, 4, 0), range(0, 10, 1)], 1), 1);
  // Of two ranges of the same width the first one counts.
  assert.equal(lineCount(extents, [range(0, 10, 1), range(0, 10, 0)], 1), 1);
});

// Changed lines 2 to 7 of lib.mjs; a V8 coverage file per run, written as Node writes them.
const COVERED_MODULE = `export const base = 1;
const a = 1;
const b = 2;
const c = 3;
const d = 4;
const e = 5;
const f = 6;
`;
function coverageReports(t) {
  const r = repo(t);
  writeFileSync(join(r.root, 'lib.mjs'), COVERED_MODULE);
  writeFileSync(join(r.root, 'a.py'), 'print(1)\n');
  const lineStart = (line) =>
    COVERED_MODULE.split('\n')
      .slice(0, line - 1)
      .join('\n').length + 1;
  const span = (from, to) => ({
    startOffset: lineStart(from),
    endOffset: lineStart(to + 1) - 1,
    count: 0,
  });
  const report = (directory, name, result) => {
    mkdirSync(join(r.root, directory), { recursive: true });
    writeFileSync(join(r.root, directory, name), JSON.stringify({ result }));
  };
  const lib = (zeros) => ({
    url: pathToFileURL(join(r.root, 'lib.mjs')).href,
    functions: [
      { ranges: [{ startOffset: 0, endOffset: COVERED_MODULE.length, count: 1 }, ...zeros] },
    ],
  });
  return { r, span, report, lib };
}

test('coverage reads every coverage file of a directory and only the scripts under the root (OSS-RL P7 RED 4)', async (t) => {
  const { changedLineCoverage } = await load('P7 RED 4');
  const { r, span, report, lib } = coverageReports(t);
  // Before the run's report: a file that is not a report, a report that is not JSON, a script without a URL, a URL
  // that no longer resolves and a script outside the root.
  report('cov/a', 'a-notes.json', []);
  writeFileSync(join(r.root, 'cov/a', 'coverage-0.json'), '{');
  report('cov/a', 'coverage-1.json', [
    { functions: [] },
    { url: pathToFileURL(join(r.root, 'gone.mjs')).href, functions: [] },
    { url: pathToFileURL(process.execPath).href, functions: [] },
    lib([span(2, 3), span(6, 7)]),
  ]);
  const coverage = changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov/a'] });
  assert.deepEqual(coverage.files, [
    { path: 'a.py', changed: 1, status: 'no-provider' },
    {
      path: 'lib.mjs',
      changed: 6,
      covered: 2,
      uncovered: [
        [2, 3],
        [6, 7],
      ],
      status: 'measured',
    },
  ]);
});

test('a changed line one run covered is covered (OSS-RL P7 RED 4)', async (t) => {
  const { changedLineCoverage } = await load('P7 RED 4');
  const { r, span, report, lib } = coverageReports(t);
  report('cov/a', 'coverage-1.json', [lib([span(2, 3), span(6, 7)])]);
  report('cov/b', 'coverage-1.json', [lib([span(6, 7)])]);
  const coverage = changedLineCoverage(r.root, {
    basis: r.base,
    coverageDirs: ['cov/a', 'cov/b'],
  });
  assert.deepEqual(
    coverage.files.find((file) => file.path === 'lib.mjs'),
    { path: 'lib.mjs', changed: 6, covered: 4, uncovered: [[6, 7]], status: 'measured' },
  );
});

// OSS-RL P7 review round 1 (m2-F4): a run of another version of a file (an earlier snapshot's output in the same
// coverage directory) is left out and counted; a file only such runs loaded is unknown.
test('a coverage run of another version of the file is left out and counted (OSS-RL P7 review r1)', async (t) => {
  const { changedLineCoverage } = await load('P7 RED 4');
  const { r, span, report, lib } = coverageReports(t);
  // A changed file after the stale one still gets its row.
  writeFileSync(join(r.root, 'z.mjs'), 'export const z = 1;\n');
  const earlier = lib([]);
  earlier.functions[0].ranges[0].endOffset -= 1;
  report('cov/a', 'coverage-1.json', [earlier]);
  assert.deepEqual(
    changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov/a'] }).files.find(
      (file) => file.path === 'lib.mjs',
    ),
    { path: 'lib.mjs', changed: 6, status: 'unknown', staleRuns: 1 },
  );
  assert.deepEqual(
    changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov/a'] }).files.at(-1),
    { path: 'z.mjs', changed: 1, status: 'unknown' },
  );
  report('cov/a', 'coverage-2.json', [lib([span(6, 7)])]);
  assert.deepEqual(
    changedLineCoverage(r.root, { basis: r.base, coverageDirs: ['cov/a'] }).files.find(
      (file) => file.path === 'lib.mjs',
    ),
    {
      path: 'lib.mjs',
      changed: 6,
      covered: 4,
      uncovered: [[6, 7]],
      status: 'measured',
      staleRuns: 1,
    },
  );
});

// OSS-RL P7 review round 1 (m1-F3): the changed paths do not move with the diff prefix settings, and a quoted path is
// read back.
test('changed lines keep their paths under diff prefix settings and quoted names (OSS-RL P7 review r1)', async (t) => {
  const { changedLines, diffPath } = await load('P7 RED 4');
  const r = repo(t);
  const names = ['dir/l"q.mjs', 'dir/한글.mjs', 'dir/tab\tname.mjs'];
  mkdirSync(join(r.root, 'dir'));
  for (const name of names) writeFileSync(join(r.root, name), 'export const v = 1;\n');
  git(r.root, 'add', '.');
  git(r.root, 'commit', '-qm', 'names');
  const base = git(r.root, 'rev-parse', 'HEAD');
  for (const name of names) writeFileSync(join(r.root, name), 'export const v = 2;\n');
  for (const [key, value] of [
    ['diff.noprefix', 'true'],
    ['diff.mnemonicPrefix', 'true'],
    ['core.quotePath', 'true'],
  ])
    git(r.root, 'config', key, value);
  assert.deepEqual(
    [...changedLines(r.root, base)],
    names.toSorted().map((name) => [name, [1]]),
  );
  assert.equal(diffPath('"b/\\355\\225\\234.mjs"'), 'b/한.mjs');
  assert.equal(diffPath('"b/a\\\\b\\"c\\td\\q"'), 'b/a\\b"c\tdq');
  assert.equal(diffPath('b/plain.mjs'), 'b/plain.mjs');
  // Octal escapes from \000 to \377, after any byte.
  assert.equal(diffPath('"b/\\011t\\177"'), 'b/\tt\u007f');
  assert.equal(diffPath('"b/x\\303\\251"'), 'b/xé');
  assert.equal(diffPath('"'), '"');
});
