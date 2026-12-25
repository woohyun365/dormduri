import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';

import { main } from '../../../agents/common/red-reason-check.mjs';

const tool = resolve(import.meta.dirname, '../../../agents/common/red-reason-check.mjs');
// Node 24 spec reporter output. `assertion.log`: two assertion failures. `mixed-enoent.log`: one assertion failure
// and one ENOENT. `import-error.log`: one assertion failure and a test file whose import is missing.
// `all-pass.log`: no failure. `tap.log`: the TAP reporter.
// Node 26 spec reporter output of a module-level throw: `module-throw.log` in the default test isolation (the error is
// printed above the block, which only says 'test failed'), `module-throw-isolation-none.log` with
// `--test-isolation=none` (the error is in the block). Vitest 5.1.1 default reporter output: `vitest-assertion.log`
// (two assertion failures, one in a describe group) and `vitest-import.log` (a suite whose import is missing, no test
// ran).
const fixtures = resolve(import.meta.dirname, 'fixtures/verification-records/red');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

function run(argv) {
  const out = [];
  const err = [];
  const code = main(argv, {
    cwd: fixtures,
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function json(text) {
  assert.match(text, /^\{/u, 'JSON output');
  return JSON.parse(text);
}

const reasons = (out) =>
  json(out).violations.map((v) => `${v.kind}:${v.test ?? v.signature ?? ''}`);

test('every failing test carrying an expected assertion reason passes', () => {
  const { code, out } = run([
    '--json',
    '--log',
    'assertion.log',
    '--expect',
    '^\\s*AssertionError',
  ]);
  assert.equal(code, 0);
  assert.deepEqual(json(out).summary, { fail: 2, failures: 2, violations: 0 });
});

test('an ENOENT failure next to an assertion failure is a violation', () => {
  const { code, out } = run(['--json', '--log', 'mixed-enoent.log', '--expect', 'AssertionError']);
  assert.equal(code, 1);
  assert.deepEqual(reasons(out), [
    'unexpected-reason:reads the fixture',
    'unexpected-signature:ENOENT',
    'unexpected-signature:ENOENT',
  ]);
});

test('an import error outside the failing test blocks is a violation', () => {
  const { code, out } = run(['--json', '--log', 'import-error.log', '--expect', 'AssertionError']);
  assert.equal(code, 1);
  assert.deepEqual(reasons(out), [
    'unexpected-signature:ERR_MODULE_NOT_FOUND',
    'unexpected-signature:ERR_MODULE_NOT_FOUND',
    'unexpected-signature:ERR_MODULE_NOT_FOUND',
    'unexpected-reason:imports.test.mjs',
  ]);
});

test('a reason named by another expect pattern is expected', () => {
  const { code, out } = run([
    '--json',
    '--log',
    'mixed-enoent.log',
    '--expect',
    'AssertionError',
    '--expect',
    'ENOENT',
  ]);
  assert.equal(code, 0);
  assert.deepEqual(json(out).summary, { fail: 2, failures: 2, violations: 0 });
});

test('a log without failures is a violation', () => {
  const { code, out } = run(['--json', '--log', 'all-pass.log', '--expect', 'AssertionError']);
  assert.equal(code, 1);
  assert.deepEqual(reasons(out), ['no-failure:']);
});

function logFile(name, lines) {
  const directory = mkdtempSync(resolve(tmpdir(), 'red-reason-check-'));
  temporary.push(directory);
  const path = resolve(directory, name);
  writeFileSync(path, `${lines.join('\n')}\n`);
  return path;
}

test('a signature word in a test title is not a failure reason', () => {
  const log = logFile('title.log', [
    '✖ reports ENOENT as a violation (1ms)',
    'ℹ fail 1',
    '',
    '✖ failing tests:',
    '',
    'test at title.test.mjs:3:1',
    '✖ reports ENOENT as a violation (1ms)',
    '  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:',
  ]);
  const { code, out } = run(['--json', '--log', log, '--expect', 'AssertionError']);
  assert.equal(code, 0);
  assert.deepEqual(json(out).summary, { fail: 1, failures: 1, violations: 0 });
});

test('a failure count without blocks or blocks without a count are violations', () => {
  const countOnly = run([
    '--json',
    '--log',
    logFile('count.log', ['ℹ tests 1', 'ℹ fail 1']),
    '--expect',
    'AssertionError',
  ]);
  assert.equal(countOnly.code, 1);
  assert.deepEqual(reasons(countOnly.out), ['no-failure-blocks:']);
  const blocksOnly = run([
    '--json',
    '--log',
    logFile('blocks.log', ['✖ reports the missing citation (1ms)', '✔ passes (1ms)']),
    '--expect',
    'AssertionError',
  ]);
  assert.equal(blocksOnly.code, 1);
  assert.deepEqual(reasons(blocksOnly.out), [
    'missing-summary:',
    'unexpected-reason:reports the missing citation',
  ]);
});

test('input errors and unsupported formats exit 2 instead of passing', () => {
  const directory = mkdtempSync(resolve(tmpdir(), 'red-reason-check-'));
  temporary.push(directory);
  const empty = resolve(directory, 'empty.log');
  writeFileSync(empty, '');
  for (const argv of [
    ['--log', 'assertion.log'],
    ['--log', 'assertion.log', '--expect', '('],
    ['--log', 'import-error.log', '--expect', ''],
    ['--log', 'import-error.log', '--expect', 'AssertionError', '--expect', '.*'],
    ['--log', 'absent.log', '--expect', 'AssertionError'],
    ['--log', empty, '--expect', 'AssertionError'],
    ['--log', 'tap.log', '--expect', 'AssertionError'],
    ['--expect', 'AssertionError'],
    ['--log', 'assertion.log', '--expect', 'AssertionError', '--bogus'],
  ]) {
    const { code, err } = run(argv);
    assert.equal(code, 2, argv.join(' '));
    assert.ok(err.length > 0, argv.join(' '));
  }
});

test('the command line exits 1 on an unexpected reason and 0 on assertion failures', () => {
  for (const [log, status] of [
    ['assertion.log', 0],
    ['mixed-enoent.log', 1],
  ]) {
    const result = spawnSync(process.execPath, [tool, '--log', log, '--expect', 'AssertionError'], {
      cwd: fixtures,
      encoding: 'utf8',
    });
    assert.equal(result.status, status, result.stderr);
  }
});

// P6 ③ RED 3: a Vitest RED log is judged as a node --test log is: the failure count of the `Tests` summary, an expected
// reason in every `FAIL` block of the failure sections, and no unexpected signature outside those reasons.
test('a Vitest RED log is judged as a node --test log is (P6 ③ RED 3)', () => {
  const expected = run(['--json', '--log', 'vitest-assertion.log', '--expect', '^AssertionError']);
  assert.equal(expected.code, 0, expected.out || expected.err);
  assert.deepEqual(json(expected.out).summary, { fail: 2, failures: 2, violations: 0 });
  assert.equal(json(expected.out).format, 'vitest');
  const other = run(['--json', '--log', 'vitest-assertion.log', '--expect', 'ENOENT']);
  assert.equal(other.code, 1, other.err);
  assert.deepEqual(reasons(other.out), [
    'unexpected-reason:sample.test.js > reports the missing citation',
    'unexpected-reason:sample.test.js > group > rejects the unknown value',
  ]);
});

// Registry S182 (#1091) changed this case: a suite that fails to import is a failure (`Test Files  1 failed`) even
// though no test ran (`Tests  no tests`), so it is no longer `no-failure`; its reason still has to be expected.
test('a Vitest suite that fails to import is a failure whose reason must be expected (P6 ③ RED 3, S182)', () => {
  const { code, out, err } = run([
    '--json',
    '--log',
    'vitest-import.log',
    '--expect',
    'AssertionError',
  ]);
  assert.equal(code, 1, err);
  assert.deepEqual(reasons(out), [
    'unexpected-reason:imports.test.js [ imports.test.js ]',
    'unexpected-signature:Cannot find module or package',
  ]);
});

// Registry S182 (#1091): the `Test Files` summary counts a suite-level failure the `Tests` summary does not, and the
// suite's ` FAIL  <file> [ <file> ]` block (no ` > <test>`) is matched against --expect.
test('a Vitest suite-level failure counts as a failure and its FAIL block is matched (S182)', () => {
  const imported = run(['--json', '--log', 'vitest-import.log', '--expect', 'Cannot find module']);
  assert.equal(imported.code, 0, imported.out || imported.err);
  assert.deepEqual(json(imported.out).summary, { fail: 1, failures: 1, violations: 0 });
  // A suite failure next to test failures: the larger count of the two summary lines.
  const mixed = run([
    '--json',
    '--log',
    logFile('mixed.log', [
      ' FAIL  imports.test.js [ imports.test.js ]',
      "Error: Cannot find module './missing-module.js' imported from /tmp/x/imports.test.js",
      '⎯⎯⎯⎯⎯⎯⎯[1/2]⎯',
      ' FAIL  a.test.js > first',
      'AssertionError: expected 1 to be 2 // Object.is equality',
      '⎯⎯⎯⎯⎯⎯⎯[2/2]⎯',
      ' Test Files  2 failed (2)',
      '      Tests  1 failed (1)',
    ]),
    '--expect',
    '^AssertionError',
    '--expect',
    'Cannot find module',
  ]);
  assert.equal(mixed.code, 0, mixed.out || mixed.err);
  assert.deepEqual(json(mixed.out).summary, { fail: 2, failures: 2, violations: 0 });
  // Both summary lines passed: still no failure.
  const passed = run([
    '--json',
    '--log',
    logFile('passed.log', [' Test Files  1 passed (1)', '      Tests  2 passed (2)']),
    '--expect',
    'AssertionError',
  ]);
  assert.equal(passed.code, 1);
  assert.deepEqual(reasons(passed.out), ['no-failure:']);
});

test('Vitest failures sharing one error, colored output and a missing summary (P6 ③ RED 3)', () => {
  const grouped = run([
    '--json',
    '--log',
    logFile('grouped.log', [
      ' FAIL  a.test.js > first',
      ' FAIL  a.test.js > second',
      'AssertionError: expected 1 to be 2 // Object.is equality',
      '',
      '⎯⎯⎯⎯⎯⎯⎯[1/1]⎯',
      '',
      ' Test Files  1 failed (1)',
      '      Tests  2 failed (2)',
    ]),
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(grouped.code, 0, grouped.out || grouped.err);
  assert.deepEqual(json(grouped.out).summary, { fail: 2, failures: 2, violations: 0 });
  // A terminal that keeps colors writes ANSI escapes around the badges and markers.
  const colored = readFileSync(resolve(fixtures, 'vitest-assertion.log'), 'utf8')
    .split('\n')
    .map((line) => (line ? `\u001b[31m${line}\u001b[39m` : line));
  const ansi = run([
    '--json',
    '--log',
    logFile('colored.log', colored),
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(ansi.code, 0, ansi.out || ansi.err);
  assert.deepEqual(json(ansi.out).summary, { fail: 2, failures: 2, violations: 0 });
  const unsummarized = run([
    '--json',
    '--log',
    logFile('unsummarized.log', [' FAIL  a.test.js > first', 'AssertionError: expected 1 to be 2']),
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(unsummarized.code, 1, unsummarized.err);
  assert.deepEqual(reasons(unsummarized.out), ['missing-summary:']);
});

// A module-level throw in the default test isolation prints its error outside the failure blocks: the block either
// is missing (`ℹ fail` only) or only says 'test failed'. The message points at `--test-isolation=none`, which puts the
// error in the block.
test('a node --test failure without its reason in a block points at --test-isolation=none (P6 ③ RED 3)', () => {
  const countOnly = run([
    '--json',
    '--log',
    logFile('count-only.log', ['ℹ tests 1', 'ℹ fail 1']),
    '--expect',
    'AssertionError',
  ]);
  assert.equal(countOnly.code, 1);
  const [blocks] = json(countOnly.out).violations;
  assert.equal(blocks.kind, 'no-failure-blocks');
  assert.match(blocks.detail, /--test-isolation=none/u);
  const placeholder = run(['--json', '--log', 'module-throw.log', '--expect', 'SyntaxError']);
  assert.equal(placeholder.code, 1);
  assert.deepEqual(reasons(placeholder.out), ['unexpected-reason:throws.test.mjs']);
  assert.match(json(placeholder.out).violations[0].detail, /--test-isolation=none/u);
  const isolated = run([
    '--json',
    '--log',
    'module-throw-isolation-none.log',
    '--expect',
    'SyntaxError',
  ]);
  assert.equal(isolated.code, 0, isolated.out);
  assert.deepEqual(json(isolated.out).summary, { fail: 1, failures: 1, violations: 0 });
});

// P6 ③ operator mutation sweep: line numbers, a FAIL header on the last line, a summary on the first line and the
// placeholder hint only for a body that only says 'test failed' (sweep/survivors.md).
test('RED reason violations keep their lines and the isolation hint only for a placeholder body', () => {
  const lineOf = (name, prefix) =>
    readFileSync(resolve(fixtures, name), 'utf8')
      .split('\n')
      .flatMap((line, index) => (line.startsWith(prefix) ? [index + 1] : []));
  const vitest = run(['--json', '--log', 'vitest-assertion.log', '--expect', 'ENOENT']);
  assert.deepEqual(
    json(vitest.out).violations.map(({ line }) => line),
    lineOf('vitest-assertion.log', ' FAIL  '),
  );
  // The no-failure line is the `Tests` summary line (S182: a suite failure is no longer a no-failure log, so a passed
  // run stands in for the suite fixture this check read before).
  const noTests = run([
    '--json',
    '--log',
    logFile('passed-run.log', ['', ' Test Files  1 passed (1)', '      Tests  1 passed (1)']),
    '--expect',
    'AssertionError',
  ]);
  assert.deepEqual(
    json(noTests.out)
      .violations.filter(({ kind }) => kind === 'no-failure')
      .map(({ line }) => line),
    [3],
  );
  // A FAIL header on the last line of a log without a final newline.
  const last = logFile('last.log', []);
  writeFileSync(
    last,
    [' Test Files  1 failed (1)', '      Tests  1 failed (1)', ' FAIL  a.test.js > last'].join(
      '\n',
    ),
  );
  assert.deepEqual(
    json(run(['--json', '--log', last, '--expect', 'AssertionError']).out).violations.map(
      ({ line, kind, test: title }) => [line, kind, title],
    ),
    [[3, 'unexpected-reason', 'a.test.js > last']],
  );
  // An `ℹ fail` summary on the first line is still the summary.
  assert.deepEqual(
    reasons(
      run(['--json', '--log', logFile('first.log', ['ℹ fail 1']), '--expect', 'AssertionError'])
        .out,
    ),
    ['no-failure-blocks:'],
  );
  // The isolation hint is for a body that only says 'test failed': not an empty body, another reason, or a body that
  // says more.
  const hint = /--test-isolation=none/u;
  const details = (argv) =>
    json(run(['--json', ...argv]).out)
      .violations.filter(({ kind }) => kind === 'unexpected-reason')
      .map(({ detail }) => detail);
  const empty = details([
    '--log',
    logFile('empty.log', ['✖ reports the missing citation (1ms)', 'ℹ fail 1']),
    '--expect',
    'AssertionError',
  ]);
  const other = details(['--log', 'mixed-enoent.log', '--expect', 'AssertionError']);
  const more = details([
    '--log',
    logFile('more.log', [
      'ℹ fail 1',
      '✖ failing tests:',
      'test at x.test.mjs:1:1',
      '✖ x (1ms)',
      "  'test failed'",
      '    at file:///x.test.mjs:1:1',
    ]),
    '--expect',
    'AssertionError',
  ]);
  for (const [label, list] of [
    ['empty', empty],
    ['other', other],
    ['more', more],
  ]) {
    assert.equal(list.length, 1, label);
    assert.doesNotMatch(list[0], hint, label);
  }
});

// KNU-CFG 14① goal 8: RED log formats beyond the node spec and Vitest TTY fixtures. `playwright-soft-assertions.log`
// (product LU1a-1: two soft assertion errors in each block) and `playwright-timeouts.log` (product LUE-3: title,
// timeout and visibility failures) are Playwright 1.x list reporter output; `vitest-unhandled-error.log` (an error
// thrown in a timer after its test passed) and `vitest-non-tty-tree.log` (failed tests in the non-TTY tree) are
// Vitest 5.1.2 output with the stdout piped. Local paths in them are replaced by /tmp/red-fixture/.
const headerLines = (name) =>
  readFileSync(resolve(fixtures, name), 'utf8')
    .split('\n')
    .flatMap((line, index) => (/^ {2}\d+\) /u.test(line) ? [index + 1] : []));

test('a Playwright list reporter RED log is judged by its numbered failure blocks (goal 8)', () => {
  const soft = run([
    '--json',
    '--log',
    'playwright-soft-assertions.log',
    '--expect',
    'toHaveAccessibleName',
    '--expect',
    'toBeGreaterThan',
  ]);
  assert.equal(soft.code, 0, soft.out || soft.err);
  assert.equal(json(soft.out).format, 'playwright');
  assert.deepEqual(json(soft.out).summary, { fail: 2, failures: 2, violations: 0 });
  const timeouts = run([
    '--json',
    '--log',
    'playwright-timeouts.log',
    '--expect',
    'toHaveTitle',
    '--expect',
    'Test timeout of \\d+ms exceeded',
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(timeouts.code, 0, timeouts.out || timeouts.err);
  assert.deepEqual(json(timeouts.out).summary, { fail: 6, failures: 6, violations: 0 });
  // Only the title failure is expected: the timeout and visibility blocks are unexpected, at their headers.
  const titleOnly = run(['--json', '--log', 'playwright-timeouts.log', '--expect', 'toHaveTitle']);
  assert.equal(titleOnly.code, 1, titleOnly.err);
  const headers = headerLines('playwright-timeouts.log');
  assert.deepEqual(
    json(titleOnly.out).violations.map(({ line, kind }) => [line, kind]),
    [1, 2, 4, 5].map((index) => [headers[index], 'unexpected-reason']),
  );
  assert.equal(
    json(titleOnly.out).violations[0].test,
    '[desktop-chromium] › e2e/not-found.spec.ts:26:3 › 없는 주소 › 직접 연 없는 주소에서 이전 화면으로는 홈으로 간다',
  );
});

test('a Playwright log keeps the summary rules and reads signatures only in error bodies (goal 8)', () => {
  const passed = run([
    '--json',
    '--log',
    logFile('passed.log', [
      'Running 1 test using 1 worker',
      '',
      '  ✓  1 [chromium] › a.spec.ts:3:5 › shows the page (120ms)',
      '',
      '  1 passed (1.2s)',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(passed.code, 1, passed.err);
  assert.deepEqual(reasons(passed.out), ['no-failure:']);
  const countOnly = run([
    '--json',
    '--log',
    logFile('count-only.log', [
      'Running 1 test using 1 worker',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › shows the page (1.0s)',
      '  1 failed',
      '    [chromium] › a.spec.ts:3:5 › shows the page ─────',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(countOnly.code, 1, countOnly.err);
  assert.deepEqual(reasons(countOnly.out), ['no-failure-blocks:']);
  const unsummarized = run([
    '--json',
    '--log',
    logFile('unsummarized.log', [
      'Running 1 test using 1 worker',
      '  1) [chromium] › a.spec.ts:3:5 › shows the page ─────',
      '    Error: expect(locator).toBeVisible() failed',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(unsummarized.code, 1, unsummarized.err);
  assert.deepEqual(reasons(unsummarized.out), ['missing-summary:']);
  // A signature word in a title, a code frame or an attachment path is not a reason; one in the error body is.
  const titled = run([
    '--json',
    '--log',
    logFile('titled.log', [
      'Running 2 tests using 1 worker',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › reports ENOENT (1.0s)',
      '  ✘  2 [chromium] › a.spec.ts:9:5 › reads the file (1.0s)',
      '',
      '  1) [chromium] › a.spec.ts:3:5 › reports ENOENT ─────',
      '    Error: expect(locator).toBeVisible() failed',
      '    > 4 |     await expect(page.getByText("ReferenceError")).toBeVisible();',
      '    attachment #1: screenshot (image/png) ─────',
      '    test-results/a-reports-ENOENT-chromium/test-failed-1.png',
      '',
      '  2) [chromium] › a.spec.ts:9:5 › reads the file ─────',
      "    Error: ENOENT: no such file or directory, open 'fixture.json'",
      '',
      '  2 failed',
      '    [chromium] › a.spec.ts:3:5 › reports ENOENT ─────',
      '    [chromium] › a.spec.ts:9:5 › reads the file ─────',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(titled.code, 1, titled.err);
  assert.deepEqual(reasons(titled.out), [
    'unexpected-reason:[chromium] › a.spec.ts:9:5 › reads the file',
    'unexpected-signature:ENOENT',
  ]);
});

test('a Vitest unhandled error is a failure block matched against --expect (goal 8)', () => {
  const caught = run([
    '--json',
    '--log',
    'vitest-unhandled-error.log',
    '--expect',
    "TypeError: Cannot read properties of null \\(reading 'citation'\\)",
  ]);
  assert.equal(caught.code, 0, caught.out || caught.err);
  assert.deepEqual(json(caught.out).summary, { fail: 1, failures: 1, violations: 0 });
  const other = run([
    '--json',
    '--log',
    'vitest-unhandled-error.log',
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(other.code, 1, other.err);
  assert.deepEqual(reasons(other.out), ['unexpected-reason:Uncaught Exception']);
  assert.equal(json(other.out).violations[0].line, 9);
});

test('a Vitest non-TTY tree log keeps its judgment (goal 8 positive control)', () => {
  const expected = run([
    '--json',
    '--log',
    'vitest-non-tty-tree.log',
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(expected.code, 0, expected.out || expected.err);
  assert.deepEqual(json(expected.out).summary, { fail: 2, failures: 2, violations: 0 });
  const other = run(['--json', '--log', 'vitest-non-tty-tree.log', '--expect', 'ENOENT']);
  assert.equal(other.code, 1, other.err);
  assert.deepEqual(reasons(other.out), [
    'unexpected-reason:sample.test.js > group > rejects the unknown value',
    'unexpected-reason:sample.test.js > reports the missing citation',
  ]);
});

// KNU-CFG 14① mutation sweep: the block edges the fixtures above do not reach. A log of two Vitest runs (the unhandled
// error run, then a run with a failed test, as one runner log holds two commands) ends the unhandled section at the
// first run's summary, so the second run's `Failed Tests` heading is not an error banner; the code frame and location
// of an unhandled error are not its reason.
test('a Vitest unhandled section ends at its summary and its code frame is not a reason (goal 8)', () => {
  const unhandled = readFileSync(resolve(fixtures, 'vitest-unhandled-error.log'), 'utf8').trimEnd();
  const twoRuns = logFile('two-runs.log', [
    unhandled,
    '',
    ' RUN  v5.1.2 /tmp/red-fixture/vitest',
    '',
    ' ❯ order.test.js (1 test | 1 failed) 24ms',
    '   × reports the missing citation 2ms',
    '',
    '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯',
    '',
    ' FAIL  order.test.js > reports the missing citation',
    'AssertionError: expected 1 to be 2 // Object.is equality',
    '',
    ' ❯ order.test.js:8:13',
    '      8|   expect(1).toBe(2);',
    '       |             ^',
    '',
    '⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯',
    '',
    ' Test Files  1 failed (1)',
    '      Tests  1 failed (1)',
  ]);
  const both = run([
    '--json',
    '--log',
    twoRuns,
    '--expect',
    "TypeError: Cannot read properties of null \\(reading 'citation'\\)",
    '--expect',
    '^AssertionError',
  ]);
  assert.equal(both.code, 0, both.out || both.err);
  // The count is the last run's summary (review round 1 m1-F4); the blocks are every run's.
  assert.deepEqual(
    json(both.out).summary,
    { fail: 1, failures: 2, violations: 0 },
    'the second run fails one test; one unhandled block and one FAIL block',
  );
  // `null.citation` is only in the code frame (`2|   setTimeout(() => { null.citation; }, 0);`).
  const frame = run([
    '--json',
    '--log',
    'vitest-unhandled-error.log',
    '--expect',
    'null\\.citation',
  ]);
  assert.equal(frame.code, 1, frame.err);
  assert.deepEqual(reasons(frame.out), ['unexpected-reason:Uncaught Exception']);
});

// A Playwright block body after an attachment section (the retry's error), a code frame and stack that alone name the
// expected matcher, an indented numbered list in an error (a strict mode violation lists its elements as `1) …`) and
// the summary of the last of two runs.
test('a Playwright block reads the retry error after an attachment, not its source, and only 2-space headers (goal 8)', () => {
  const header = '  1) [chromium] › a.spec.ts:3:5 › shows the page ─────';
  const summary = ['', '  1 failed', '    [chromium] › a.spec.ts:3:5 › shows the page ─────'];
  const retried = run([
    '--json',
    '--log',
    logFile('retried.log', [
      'Running 1 test using 1 worker',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › shows the page (1.0s)',
      '  ✘  2 [chromium] › a.spec.ts:3:5 › shows the page (retry #1) (1.0s)',
      '',
      header,
      '    Error: expect(locator).toBeVisible() failed',
      '    attachment #1: screenshot (image/png) ──────────',
      '    test-results/a-shows-the-page-chromium/test-failed-1.png',
      '    ────────────────────────────────────────────────',
      '    Retry #1 ───────────────────────────────────────',
      "    Error: ENOENT: no such file or directory, open 'fixture.json'",
      ...summary,
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(retried.code, 1, retried.err);
  assert.deepEqual(reasons(retried.out), ['unexpected-signature:ENOENT']);
  const sourceOnly = run([
    '--json',
    '--log',
    logFile('source-only.log', [
      'Running 1 test using 1 worker',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › shows the page (1.0s)',
      '',
      header,
      '    Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3000/',
      "    > 4 |   await expect(page.getByRole('heading')).toBeVisible();",
      '        |                                            ^',
      '      at /tmp/red-fixture/e2e/a.spec.ts:4:43',
      ...summary,
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(sourceOnly.code, 1, sourceOnly.err);
  assert.deepEqual(reasons(sourceOnly.out), [
    'unexpected-reason:[chromium] › a.spec.ts:3:5 › shows the page',
  ]);
  const strict = run([
    '--json',
    '--log',
    logFile('strict.log', [
      'Running 1 test using 1 worker',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › shows the page (1.0s)',
      '',
      header,
      "    Error: locator.click: Error: strict mode violation: getByRole('button') resolved to 2 elements:",
      "        1) <button type=\"submit\">Save</button> aka getByRole('button', { name: 'Save' })",
      "        2) <button type=\"button\">Cancel</button> aka getByRole('button', { name: 'Cancel' })",
      '',
      '    Call log:',
      "      - waiting for getByRole('button')",
      ...summary,
    ]),
    '--expect',
    'strict mode violation',
  ]);
  assert.equal(strict.code, 0, strict.out || strict.err);
  assert.deepEqual(json(strict.out).summary, { fail: 1, failures: 1, violations: 0 });
  // The count is the last run's summary, as a node --test or Vitest log is read.
  const twoRuns = run([
    '--json',
    '--log',
    logFile('two-runs.log', [
      'Running 1 test using 1 worker',
      header,
      '    Error: expect(locator).toBeVisible() failed',
      '',
      '  1 failed',
      'Running 2 tests using 1 worker',
      header,
      '    Error: expect(locator).toBeVisible() failed',
      '  2) [chromium] › a.spec.ts:9:5 › shows the menu ─────',
      '    Error: expect(locator).toBeVisible() failed',
      '',
      '  2 failed',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(twoRuns.code, 0, twoRuns.out || twoRuns.err);
  assert.equal(json(twoRuns.out).summary.fail, 2);
});

// Review round 1 (m1-F4): the Playwright `<n> failed` count and the Vitest `Errors` and `Test Files` counts are the last
// run's, as the node --test `ℹ fail` and Vitest `Tests` counts are, so an earlier run's failure does not make a log
// whose last run passed a RED.
test('an earlier run failure does not count when the last run passed (goal 8)', () => {
  const playwright = run([
    '--json',
    '--log',
    logFile('passed-after-failed.log', [
      'Running 1 test using 1 worker',
      '  1) [chromium] › a.spec.ts:3:5 › shows the page ─────',
      '    Error: expect(locator).toBeVisible() failed',
      '',
      '  1 failed',
      'Running 1 test using 1 worker',
      '  ✓  1 [chromium] › a.spec.ts:3:5 › shows the page (120ms)',
      '',
      '  1 passed (1.2s)',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(playwright.code, 1, playwright.out || playwright.err);
  assert.deepEqual(reasons(playwright.out), ['no-failure:']);
  assert.equal(json(playwright.out).summary.fail, 0);
  const unhandled = readFileSync(resolve(fixtures, 'vitest-unhandled-error.log'), 'utf8').trimEnd();
  const vitest = run([
    '--json',
    '--log',
    logFile('vitest-passed-after-error.log', [
      unhandled,
      '',
      ' RUN  v5.1.2 /tmp/red-fixture/vitest',
      '',
      ' ✓ order.test.js (1 test) 2ms',
      '',
      ' Test Files  1 passed (1)',
      '      Tests  1 passed (1)',
      '   Start at  20:40:00',
      '   Duration  100ms',
    ]),
    '--expect',
    "TypeError: Cannot read properties of null \\(reading 'citation'\\)",
  ]);
  assert.equal(vitest.code, 1, vitest.out || vitest.err);
  assert.deepEqual(reasons(vitest.out), ['no-failure:']);
  assert.equal(json(vitest.out).summary.fail, 0);
});

// A count-shaped line a test prints during the last run is not that run's count: the count is its last summary line.
test('a count-shaped line before the last Playwright summary is not the failure count (goal 8)', () => {
  const result = run([
    '--json',
    '--log',
    logFile('playwright-count-shaped-output.log', [
      'Running 2 tests using 1 worker',
      '  9 failed attempts were retried by the page',
      '  ✘  1 [chromium] › a.spec.ts:3:5 › shows the page (1.0s)',
      '  ✓  2 [chromium] › b.spec.ts:3:5 › lists the rows (120ms)',
      '',
      '  1) [chromium] › a.spec.ts:3:5 › shows the page ─────',
      '    Error: expect(locator).toBeVisible() failed',
      '',
      '  1 failed',
      '    [chromium] › a.spec.ts:3:5 › shows the page',
      '  1 passed (2.1s)',
    ]),
    '--expect',
    'toBeVisible',
  ]);
  assert.equal(result.code, 0, result.out || result.err);
  assert.deepEqual(json(result.out).summary, { fail: 1, failures: 1, violations: 0 });
});

// OSS-RL P12 R12-3: --expect is a regular expression, which the messages did not say: a text with parentheses given as it
// is matches nothing, or is no valid pattern.
test('the messages say that --expect is a regular expression and how to match a parenthesis (OSS-RL P12 R12-3)', () => {
  const guide = /--expect is a regular expression.*\\\(.*\\\[/u;
  const unmatched = run(['--json', '--log', 'assertion.log', '--expect', 'label(a)']);
  assert.equal(unmatched.code, 1);
  const { violations } = json(unmatched.out);
  assert.equal(violations.length, 2);
  for (const { kind, detail } of violations) {
    assert.equal(kind, 'unexpected-reason');
    assert.match(detail, guide, 'R12-3: a reason no line matches');
  }
  for (const source of ['label(', '[a', '', 'a*']) {
    const wrong = run(['--log', 'assertion.log', '--expect', source]);
    assert.equal(wrong.code, 2, source);
    assert.match(wrong.err, guide, `R12-3: --expect ${JSON.stringify(source)}`);
  }
});

test('a log of an unknown format says how to run a tool such as promtool (OSS-RL P12 R12-3)', () => {
  const root = mkdtempSync(resolve(tmpdir(), 'red-reason-promtool-'));
  temporary.push(root);
  const path = resolve(root, 'promtool.log');
  writeFileSync(path, 'Unit Testing:  rules.test.yml\n  FAILED:\n    alertname: Down, time: 5m,\n');
  const { code, err } = run(['--log', path, '--expect', 'alertname']);
  assert.equal(code, 2);
  assert.match(err, /^unsupported log/u);
  assert.match(err, /promtool.*`node --test`/u, 'R12-3: a tool with a format of its own');
});
