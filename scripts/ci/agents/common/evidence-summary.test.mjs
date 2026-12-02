import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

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
    runnerGapIssues([gap, { ...gap, receiver: 'post-run' }, { ...gap, receiver: 'none' }]),
    [],
  );
  for (const reason of ['', '  ', undefined])
    assert.ok(
      runnerGapIssues([{ ...gap, reason }]).some((issue) => issue.includes(GAP_REASON_MISSING)),
      `reason ${JSON.stringify(reason)}`,
    );
  assert.deepEqual(runnerGapIssues([{ ...gap, receiver: 'later' }]), [
    'gaps[0].receiver is one of ci, post-run, none',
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
