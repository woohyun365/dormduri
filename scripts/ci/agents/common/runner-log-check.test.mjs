import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import { main } from '../../../agents/common/runner-log-check.mjs';

const tool = resolve(import.meta.dirname, '../../../agents/common/runner-log-check.mjs');
const fixtures = resolve(import.meta.dirname, 'fixtures/verification-records/runner');
const temporary = [];
test.after(() => temporary.forEach((path) => rmSync(path, { recursive: true, force: true })));

const DIGEST = 'sha256:57e3babd7077b0d3a8e000f8d4b0a91892b0fcaff7e83f0f50ab8d232d896085';
const HEADER = `KNU review snapshot ${DIGEST}`;

// The default root is the git repository of the working directory, so each fixture is a repository.
// `logs/run.log` holds one run: header, a shasum line naming `notes/records 4.md`, a `sha256:` line ending in
// `install 42`, the run's result lines (`ℹ pass 873`, `Install dependencies=28`, `10 failed`) and `exit=0`.
function record(fields = {}) {
  return {
    command: 'node --test scripts/ci/agents/common/citation-check.test.mjs',
    exit: 0,
    environment: 'node v24',
    observedResult: 'all tests pass `ℹ pass 873`',
    outputPaths: ['logs/run.log'],
    sourceDigest: DIGEST,
    ...fields,
  };
}

function fixture(evidence) {
  const root = mkdtempSync(resolve(tmpdir(), 'runner-log-check-'));
  temporary.push(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  cpSync(fixtures, resolve(root, 'logs'), { recursive: true });
  writeFileSync(
    resolve(root, 'evidence.json'),
    typeof evidence === 'string' ? evidence : JSON.stringify(evidence),
  );
  return root;
}

function run(argv, cwd) {
  const out = [];
  const err = [];
  const code = main(argv, { cwd, log: (line) => out.push(line), error: (line) => err.push(line) });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

function check(records, header = HEADER) {
  const root = fixture({ runner: 'parent', records });
  return run(['--json', '--evidence', 'evidence.json', '--header', header], root);
}

function json(text) {
  assert.match(text, /^\{/u, 'JSON output');
  return JSON.parse(text);
}

const kinds = (out) => json(out).violations.map(({ record: index, kind }) => [index, kind]);

test('a record whose outputs, header, exit, digest and summary fragments match passes', () => {
  const { code, out } = check([
    record({ observedResult: 'pass `ℹ pass 873`, install `Install dependencies=28`, `exit=0`' }),
    record({ outputPaths: ['logs/result.json'], observedResult: 'reviewer returned PASS' }),
    record({ sourceDigest: undefined, observedResult: undefined }),
  ]);
  assert.equal(code, 0);
  assert.deepEqual(json(out).summary, {
    records: 3,
    outputs: 3,
    fragments: 3,
    unverifiedSummaries: 2,
    violations: 0,
  });
});

test('record defects are violations: outputs, header, exit and digest', () => {
  const { code, out } = check([
    record({ outputPaths: [] }),
    record({ outputPaths: undefined }),
    record({ outputPaths: ['logs/absent.log'] }),
    record({ exit: 1 }),
    record({ sourceDigest: `sha256:${'0'.repeat(64)}` }),
    record({ outputPaths: ['logs/other-header.log'] }),
    record({ exit: '0' }),
    'not a record',
    record({ observedResult: 42 }),
  ]);
  assert.equal(code, 1);
  assert.deepEqual(kinds(out), [
    [0, 'missing-output'],
    [0, 'summary-mismatch'],
    [1, 'missing-output'],
    [1, 'summary-mismatch'],
    [2, 'output-missing'],
    [2, 'summary-mismatch'],
    [3, 'exit-mismatch'],
    [4, 'digest-mismatch'],
    [5, 'header-mismatch'],
    [6, 'invalid-record'],
    [7, 'invalid-record'],
    [8, 'invalid-record'],
  ]);
});

test('summary fragments must appear as a token on a result line of the record log', () => {
  const { code, out } = check([
    record({ observedResult: 'pass `ℹ pass 87`' }),
    record({ observedResult: 'leading boundary `0 failed`' }),
    record({ observedResult: 'digest line only `records 4`' }),
    record({ observedResult: 'sha256 line only `install 42`' }),
    record({ observedResult: 'header only `KNU review snapshot`' }),
    record({ outputPaths: ['logs/result.json'], observedResult: 'no log `ℹ pass 873`' }),
    record({ observedResult: 'bare numbers `41` and `208`' }),
    record({ observedResult: 'empty `` fragment' }),
    record({ observedResult: 'hex only `57e3babd`' }),
    record({ observedResult: 'unpaired `ℹ pass 873' }),
  ]);
  assert.equal(code, 1);
  assert.deepEqual(kinds(out), [
    [0, 'summary-mismatch'],
    [1, 'summary-mismatch'],
    [2, 'summary-mismatch'],
    [3, 'summary-mismatch'],
    [4, 'summary-mismatch'],
    [5, 'summary-mismatch'],
    [6, 'invalid-fragment'],
    [6, 'invalid-fragment'],
    [7, 'invalid-fragment'],
    [8, 'invalid-fragment'],
    [9, 'invalid-fragment'],
  ]);
});

test('input errors exit 2 instead of passing', () => {
  const valid = { runner: 'parent', records: [record()] };
  for (const [evidence, argv] of [
    [valid, ['--header', HEADER]],
    [valid, ['--evidence', 'evidence.json']],
    [valid, ['--evidence', 'evidence.json', '--header', 'KNU review snapshot']],
    [valid, ['--evidence', 'absent.json', '--header', HEADER]],
    [valid, ['--evidence', 'evidence.json', '--header', HEADER, '--bogus']],
    ['{"records": [', ['--evidence', 'evidence.json', '--header', HEADER]],
    [{ runner: 'parent', records: [] }, ['--evidence', 'evidence.json', '--header', HEADER]],
    [{ runner: 'parent' }, ['--evidence', 'evidence.json', '--header', HEADER]],
  ]) {
    const { code, err } = run(argv, fixture(evidence));
    assert.equal(code, 2, argv.join(' '));
    assert.ok(err.length > 0, argv.join(' '));
  }
});

test('the command line exits 1 on violations and 0 on a matching record', () => {
  for (const [records, status] of [
    [[record()], 0],
    [[record({ exit: 1 })], 1],
  ]) {
    const root = fixture({ runner: 'parent', records });
    const result = spawnSync(
      process.execPath,
      [tool, '--root', root, '--evidence', 'evidence.json', '--header', HEADER],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(result.status, status, result.stderr);
  }
});

// A step that runs a command several times ends each run with a whole-line `exit=<n>`. The record's exit is compared
// with the last one, so an earlier failing run would stay hidden behind a final exit=0.
function logCheck(lines, recordFields = {}) {
  const root = fixture({
    runner: 'parent',
    records: [
      record({ outputPaths: ['logs/steps.log'], observedResult: 'steps ran', ...recordFields }),
    ],
  });
  writeFileSync(resolve(root, 'logs/steps.log'), `${[HEADER, ...lines].join('\n')}\n`);
  return { ...run(['--json', '--evidence', 'evidence.json', '--header', HEADER], root), root };
}

test('an earlier whole-line exit that failed behind a final exit=0 is repeated-step-exit-hidden (RL-P2 RED 7)', () => {
  const hidden = logCheck(['run 1', 'exit=1', 'run 2', 'exit=0']);
  assert.equal(hidden.code, 1, 'a hidden failing step exit is a violation');
  const [violation] = json(hidden.out).violations;
  assert.equal(violation.kind, 'repeated-step-exit-hidden');
  assert.equal(violation.path, 'logs/steps.log');
  // The message points at the rule for writing exit lines.
  assert.match(violation.detail, /rg exit=1/u);
  // Every run passed, or the record itself carries the failure: nothing is hidden.
  assert.equal(logCheck(['run 1', 'exit=0', 'run 2', 'exit=0']).code, 0);
  assert.equal(
    json(logCheck(['run 1', 'exit=1', 'run 2', 'exit=1'], { exit: 1 }).out).violations.length,
    0,
  );
});

test('a search exit written with its command name is not a step exit (RL-P2 RED 7)', () => {
  // A self-consistency check log as the dispatch step asks for: search exits carry the command name, and the one
  // whole-line exit is the end of the bundle.
  const checked = logCheck([
    '$ rg -n old-term docs',
    'rg exit=1',
    '$ node check.mjs',
    'check ok',
    'exit=0',
  ]);
  assert.equal(checked.code, 0, checked.out);
  assert.deepEqual(json(checked.out).violations, []);
  // Indented or prefixed lines are not whole-line exits either.
  assert.equal(logCheck(['  note: exit=1 was expected here', 'exit=0']).code, 0);
});

// P6 ③: one log, one record per summary, so each record's message is judged against the same result lines.
function stepsRoot(lines, summaries) {
  const root = fixture({
    runner: 'parent',
    records: summaries.map((observedResult) =>
      record({ outputPaths: ['logs/steps.log'], observedResult }),
    ),
  });
  writeFileSync(resolve(root, 'logs/steps.log'), `${[HEADER, ...lines].join('\n')}\n`);
  return root;
}
const checkJson = (root) =>
  run(['--json', '--evidence', 'evidence.json', '--header', HEADER], root);

// The log a runner left: a labeled count, a PR number, a label made of hex letters, a word after a dot, a digest line
// and a plain result word.
const SHAPE_LINES = [
  '$ node --test a.test.mjs',
  'ℹ pass 41',
  'merged PR #961 into dev',
  'bad=0 ok=3',
  'x.concat(y) returned',
  `basis sha256:${'a'.repeat(64)} install 42`,
  'Result: PASS',
  'exit=0',
];

test('a rejected fragment names its reason and the fragment shape the log line holds (P6 ③ RED 1)', () => {
  const { code, out } = checkJson(
    stepsRoot(SHAPE_LINES, [
      'count only `41`',
      'number only `#961`',
      'hex letters as a label `bad=0`',
      'word after a dot `concat`',
      'cut count `ℹ pass 4`',
      'digest line only `install 42`',
      'emphasis `**PASS**`',
      'unpaired `ℹ pass 41',
    ]),
  );
  assert.equal(code, 1);
  const { violations } = json(out);
  assert.deepEqual(
    violations.map(({ record: index, kind, suggestion }) => [index, kind, suggestion]),
    [
      [0, 'invalid-fragment', 'pass 41'],
      [1, 'invalid-fragment', 'PR #961'],
      [2, 'invalid-fragment', 'bad=0 ok=3'],
      [3, 'summary-mismatch', 'x.concat(y)'],
      [4, 'summary-mismatch', 'ℹ pass 41'],
      [5, 'summary-mismatch', undefined],
      [6, 'summary-mismatch', 'PASS'],
      [7, 'invalid-fragment', undefined],
    ],
  );
  const detail = (index) => violations.find(({ record: at }) => at === index).detail;
  assert.match(detail(0), /label/u, 'an unlabeled fragment needs the label printed with it');
  assert.match(detail(3), /token/u, 'a fragment must start and end at a token boundary');
  assert.match(detail(4), /token/u);
  assert.match(detail(5), /digest/u, 'a digest line is not a result line');
  assert.match(detail(6), /emphasis/u, 'Markdown emphasis is not in the log');
  assert.match(detail(7), /backtick/u, 'an odd backtick count cannot be split');
  // The text output carries the suggested fragment too.
  const text = run(
    ['--evidence', 'evidence.json', '--header', HEADER],
    stepsRoot(SHAPE_LINES, ['count only `41`']),
  );
  assert.equal(text.code, 1);
  assert.ok(text.out.includes('`pass 41`'), text.out);
});

// P6 ③ operator mutation sweep: cases the RED 1 test left unguarded (sweep/survivors.md).
test('fragment messages keep every fragment, the pair rule, the first line and the text columns', () => {
  const lines = [...SHAPE_LINES, '73 / 88 done'];
  const { violations } = json(
    checkJson(
      stepsRoot(lines, [
        'label after it `88`',
        'no labeled pair `73`',
        'spaced `73 /`',
        'empty then unlabeled `` and `41`',
        'three backticks `a` b `c',
      ]),
    ).out,
  );
  assert.deepEqual(
    violations.map(({ record: index, kind, fragment, suggestion }) => [
      index,
      kind,
      fragment,
      suggestion,
    ]),
    [
      [0, 'invalid-fragment', '88', '88 done'],
      [1, 'invalid-fragment', '73', undefined],
      [2, 'invalid-fragment', '73 /', undefined],
      [3, 'invalid-fragment', '', undefined],
      [3, 'invalid-fragment', '41', 'pass 41'],
      [4, 'invalid-fragment', undefined, undefined],
    ],
  );
  assert.match(violations[5].detail, /backtick count 3 is odd/u);
  // The first line of a log is the header slot, never a result line, even when it is not the header.
  const root = fixture({
    runner: 'parent',
    records: [record({ outputPaths: ['logs/noheader.log'], observedResult: '`Result: PASS`' })],
  });
  writeFileSync(resolve(root, 'logs/noheader.log'), 'Result: PASS\nexit=0\n');
  assert.deepEqual(kinds(checkJson(root).out), [
    [0, 'header-mismatch'],
    [0, 'summary-mismatch'],
  ]);
  // The text output names the rejected fragment in its own column.
  const text = run(
    ['--evidence', 'evidence.json', '--header', HEADER],
    stepsRoot(SHAPE_LINES, ['count only `41`']),
  );
  assert.ok(text.out.includes('\tinvalid-fragment\t`41`\t'), text.out);
});

test('a positional evidence argument is refused with the option usage (P6 ③ RED 1)', () => {
  const { code, err } = run(['evidence.json'], fixture({ runner: 'parent', records: [record()] }));
  assert.equal(code, 2);
  assert.ok(err.includes('--evidence <JSON> --header "<logHeader>"'), err);
});

// P6 ③ RED 2: a zero-hit search exit (`rg exit=1`) claims an absence; the same record needs the positive control that
// shows the search can hit (`control rg exit=0`). Without one the check warns and keeps its exit.
const ABSENCE_LINES = [
  '$ rg -n old-term docs',
  'rg exit=1',
  '$ git grep -n old-term -- docs',
  'git grep exit=1',
  '$ rg -n old-term docs # the revision before the change',
  'control rg exit=0',
  'exit=0',
];

test('a zero-hit search fragment without a positive control is a warning that keeps the exit (P6 ③ RED 2)', () => {
  const root = stepsRoot(ABSENCE_LINES, [
    'absent `rg exit=1`',
    'absent `rg exit=1`, found before the change `control rg exit=0`',
    'absent `git grep exit=1`',
    'no search fragment `exit=0`',
  ]);
  const { code, out } = checkJson(root);
  assert.equal(code, 0, out);
  const result = json(out);
  assert.deepEqual(result.violations, []);
  assert.ok(Array.isArray(result.warnings), 'the JSON output lists warnings');
  assert.deepEqual(
    result.warnings.map(({ record: index, kind, fragment }) => [index, kind, fragment]),
    [
      [0, 'absence-without-control', 'rg exit=1'],
      [2, 'absence-without-control', 'git grep exit=1'],
    ],
  );
  assert.match(result.warnings[0].detail, /control rg exit=0/u, 'the warning names the control');
  const text = run(['--evidence', 'evidence.json', '--header', HEADER], root);
  assert.equal(text.code, 0);
  assert.ok(text.out.includes('absence-without-control'), text.out);
  // A violation in the same record still decides the exit.
  const failing = checkJson(stepsRoot(ABSENCE_LINES, ['absent `rg exit=1` and `rg exit=2`']));
  assert.equal(failing.code, 1);
  assert.deepEqual(
    json(failing.out).violations.map(({ kind }) => kind),
    ['summary-mismatch'],
  );
  assert.equal(json(failing.out).warnings?.length, 1);
});

// KNU-CFG 14① goal 9: a logged search command line (`$ rg …`) shows two zero-hit claims false. A piped search whose
// exit line says 0 with no result line before it took the pipe end's exit (product backoffice-design readiness:
// `rg … | sed | cut; echo "rg exit=$?"`), and an rg search of a directory under an ignored root without --no-ignore
// skips the ignored files (product OD4 observation 2; rg 15.2.0 measured: a directory it is given keeps the ignore
// rules, a file it is given is searched). The lines are the shapes of the readiness reproduction
// (config-guidance readiness `review/r1-repro/false-zero.log`) and the product pre-launch-major-upgrade consistency
// log, whose arguments were printed without their quotes.
const FALSE_ZERO_LINES = [
  `$ rg -n -F 'useSessionNotice' apps/backoffice-web/src | sed 's/x/y/' | cut -c1-80; echo "rg exit=$?"`,
  'rg exit=0',
  "$ rg -c -F 'NoticeBanner' .artifacts/plans/x/tree",
  'rg exit=1',
  '$ rg -n D2\\.5a → D2\\.5b .artifacts/plans/p/plan-drafts/.plans',
  'rg exit=1',
  "$ LC_ALL=C rg -c '](./plan.md' .plans",
  'baseline rg exit=1 label=old-link',
  'exit=0',
];

test('a piped search exit without results and an rg search of an ignored root are warnings that keep the exit (KNU-CFG 14① goal 9)', () => {
  const checked = logCheck(FALSE_ZERO_LINES);
  assert.equal(checked.code, 0, checked.out);
  const result = json(checked.out);
  assert.deepEqual(result.violations, []);
  // Line numbers count the header as line 1.
  assert.deepEqual(
    result.warnings.map(({ record: index, kind, path, line }) => [index, kind, path, line]),
    [
      [0, 'pipe-exit-without-results', 'logs/steps.log', 3],
      [0, 'ignored-root-search', 'logs/steps.log', 5],
      [0, 'ignored-root-search', 'logs/steps.log', 7],
      [0, 'ignored-root-search', 'logs/steps.log', 9],
    ],
  );
  const [pipe, ignored] = result.warnings;
  assert.match(pipe.detail, /command line 2\b/u, 'the warning names the command line');
  assert.match(pipe.detail, /PIPESTATUS\[0\]/u, 'the warning names the search exit to write');
  assert.match(ignored.detail, /\.artifacts\/plans\/x\/tree under the ignored root \.artifacts/u);
  assert.match(ignored.detail, /--no-ignore/u);
  const text = run(['--evidence', 'evidence.json', '--header', HEADER], checked.root);
  assert.equal(text.code, 0);
  assert.ok(
    text.out.includes('record 0\twarning pipe-exit-without-results\tlogs/steps.log:3\t'),
    text.out,
  );
  // A violation in the same record still decides the exit.
  const failing = logCheck(FALSE_ZERO_LINES, { exit: 1 });
  assert.equal(failing.code, 1);
  assert.deepEqual(
    json(failing.out).violations.map(({ kind }) => kind),
    ['exit-mismatch'],
  );
  assert.equal(json(failing.out).warnings.length, 4);
});

test('a search exit the command line shows as its own, found, a file or past the ignore rules is no warning (KNU-CFG 14① goal 9)', () => {
  const quiet = (lines) => json(logCheck([...lines, 'exit=0']).out).warnings;
  const cases = {
    'the search exit through PIPESTATUS': [
      `$ rg -n x src | cut -c1-80; echo "rg exit=\${PIPESTATUS[0]}"`,
      'rg exit=0',
    ],
    'set -o pipefail': ['$ set -o pipefail; rg -n x src | cut -c1-80', 'rg exit=0'],
    'a piped exit 0 with a result line': [
      '$ rg -n x src | cut -c1-80',
      'src/a.ts:1:x',
      'rg exit=0',
    ],
    'a piped exit 1': ['$ rg -n x src | cut -c1-80', 'rg exit=1'],
    'a quiet search': ['$ rg -q x src | head -1', 'rg exit=0'],
    'a pipe whose last stage writes a file': [
      '$ rg -n x src | cut -d: -f1 > hits.txt',
      'rg exit=0',
    ],
    'a note after the pipe, not a command': ['$ rg -n "a|b" <memo> | 6~15줄 제외', 'rg exit=0'],
    'a pattern pipe printed without its quotes leaves a quote open': [
      `$ git grep -n -P "a['"\`]b|c|d" HEAD -- scripts`,
      'git grep exit=0',
    ],
    'a pipe into the search': ['$ cat list.txt | rg -n x', 'rg exit=0'],
    '--no-ignore': ['$ rg --no-ignore -n x .artifacts/plans/x', 'rg exit=1'],
    '--no-ignore-vcs': ['$ rg --no-ignore-vcs -n x .plans', 'rg exit=1'],
    '-u in a flag cluster': ['$ rg -nu x .local-docs', 'rg exit=1'],
    'a file under an ignored root': ['$ rg -n x .local-docs/product-handoff.md', 'rg exit=1'],
    'a hit under an ignored root': [
      '$ rg -n x .artifacts/plans/x',
      '.artifacts/plans/x/a.md:1:x',
      'rg exit=0',
    ],
    'an ignored root as the pattern': ['$ rg -n .artifacts/x docs', 'rg exit=1'],
    'an ignored root as an option value': ['$ rg -g .artifacts/x -n y docs', 'rg exit=1'],
    'an ignored root as a -e pattern': ['$ rg -n -e .artifacts docs', 'rg exit=1'],
    'a path with a shell variable': ['$ rg -n x $E/red', 'rg exit=1'],
    'git grep of an ignored root': ['$ git grep -n x -- .plans', 'git grep exit=1'],
    'a search exit of another tool': ['$ git grep -n x | cut -c1-9', 'rg exit=0'],
    'a step exit between': ['$ rg -n x src | cut -c1-80', 'exit=0', 'rg exit=0'],
    'a step exit between an ignored-root search and its exit': [
      '$ rg -n x .plans',
      'exit=0',
      'rg exit=1',
    ],
    'no command line': ['15:19개', 'rg exit=0 label=F2-owner-19', 'rg exit=1 label=gone'],
    // Mutation sweep edges: a quote left open after a command word, a note after a command, a long option value that
    // would otherwise shift the pattern, and a last segment that is a shell variable.
    'a quote left open in a later stage': ['$ rg -n x src | grep -v "a b', 'rg exit=0'],
    'a note after a command stage': ['$ rg -n x src | cut -c1-80 | 6~15줄 제외', 'rg exit=0'],
    'an ignored root as the pattern after a long option value': [
      "$ rg --glob '*.md' .plans docs",
      'rg exit=1',
    ],
    'a last segment that is a shell variable': ['$ rg -n x .artifacts/plans/$LOG', 'rg exit=1'],
  };
  for (const [name, lines] of Object.entries(cases)) assert.deepEqual(quiet(lines), [], name);
});

// The same mutation sweep edges in the warning direction: each command line below is a piped search whose exit is
// the pipe end's, or an rg search of a directory under an ignored root, and gives its one warning at the exit line.
test('a redirection, a later pipeline, an assignment, git -C, an option form or -- keeps the warning (KNU-CFG 14① goal 9)', () => {
  const pipe = 'pipe-exit-without-results';
  const ignored = 'ignored-root-search';
  const cases = {
    'stderr joined to the pipe': ['$ rg -n x src 2>&1 | cut -c1-80', 'rg exit=0', pipe],
    'stderr of the last stage to a file': [
      '$ rg -n x src | cut -c1-80 2>/dev/null',
      'rg exit=0',
      pipe,
    ],
    'a pipeline after ||': ['$ rg -n x src | cut -c1-80 || true', 'rg exit=0', pipe],
    'an assignment before a later command': ['$ rg -n x src | LC_ALL=C sort', 'rg exit=0', pipe],
    'git grep': ['$ git grep -n x | cut -c1-80', 'git grep exit=0', pipe],
    'git -C before grep': ['$ git -C ../repo grep -n x | cut -c1-80', 'git grep exit=0', pipe],
    'a long option with its value after =': ['$ rg --glob=*.md x .plans', 'rg exit=1', ignored],
    'a -e pattern': ['$ rg -n -e x .plans', 'rg exit=1', ignored],
    'operands after --': ['$ rg -n -- -x .plans', 'rg exit=1', ignored],
  };
  for (const [name, [command, exit, kind]] of Object.entries(cases))
    assert.deepEqual(
      json(logCheck([command, exit, 'exit=0']).out).warnings.map(({ kind, line }) => [kind, line]),
      [[kind, 3]],
      name,
    );
});

// KNU-CFG 14① review round 1 (m2-F3): a blank line between a search command line and its exit line is not a result
// line (an `echo` before the exit line prints one), so a piped search with only a blank line keeps the warning; a
// result line still answers it.
test('a blank line before a piped search exit is not a result line (KNU-CFG 14① goal 9)', () => {
  const warnings = (lines) =>
    json(logCheck(lines).out).warnings.map(({ kind, line }) => [kind, line]);
  const command = '$ rg -n x src | cut -c1-80; echo; echo "rg exit=$?"';
  assert.deepEqual(warnings([command, '', 'rg exit=0', 'exit=0']), [
    ['pipe-exit-without-results', 4],
  ]);
  assert.deepEqual(warnings([command, 'src/a.md:1:x', '', 'rg exit=0', 'exit=0']), []);
});

// P6 ③ review round 1 (m1-F3·m2-F4, m2-F3): a suggestion copies the token the fragment is a token of, not the first
// token holding it as a substring, and a backtick of the log line is not part of a suggestion.
test('a suggestion copies the token that holds the fragment as a token and leaves out backticks', () => {
  const lines = [
    'id 141 count 41',
    'mutations=118 killed=117 timeout=1 survived=0',
    'called `y.join(z)` ok',
    'merged `PR #962` ok',
    'skipped=2 total',
  ];
  const { violations } = json(
    checkJson(
      stepsRoot(lines, [
        'count `41`',
        'timeouts `1`',
        'word after a dot `join`',
        'number only `#962`',
        'first token `2`',
      ]),
    ).out,
  );
  assert.deepEqual(
    violations.map(({ record: index, kind, suggestion }) => [index, kind, suggestion]),
    [
      [0, 'invalid-fragment', 'count 41'],
      [1, 'invalid-fragment', 'timeout=1'],
      [2, 'summary-mismatch', 'y.join(z)'],
      [3, 'invalid-fragment', 'PR #962'],
      [4, 'invalid-fragment', 'skipped=2'],
    ],
  );
  // Each suggestion passes as the fragment of the same log.
  const { code } = checkJson(
    stepsRoot(
      lines,
      violations.map(({ suggestion }) => `\`${suggestion}\``),
    ),
  );
  assert.equal(code, 0);
});

// OSS-RL P5 RED 3·8: a carried record (`carriedFrom`, the review id of the round that made its log) is taken only with a
// carry basis that names that round (C1), when the producing round's runner file holds the same record and its outputs
// are unchanged (C2), its log starts with that round's header (C3), the round diff since that round is changed `.md`
// files only (C4) and no tracked `scripts/` file names a changed document by path or file name (C5).
const PRODUCED = 'aaaaaaaa-11111111';
const OTHER_ROUND = 'cccccccc-33333333';
const DIGEST_BEFORE = `sha256:${'1'.repeat(64)}`;
const HEADER_BEFORE = `KNU review snapshot ${DIGEST_BEFORE}`;
const HEADER_OTHER = `KNU review snapshot sha256:${'3'.repeat(64)}`;
const OUTPUT_DIGEST = `sha256:${'9'.repeat(64)}`;
const CARRY_LOG = [
  '$ node --test scripts/ci/sample.test.mjs',
  '✔ alpha works (1.25ms)',
  '✔ beta works (3ms)',
  'ℹ tests 2',
  'ℹ suites 0',
  'ℹ pass 2',
  'ℹ fail 0',
  'ℹ duration_ms 12.5',
  '    at file:///tmp/clone-1/scripts/ci/sample.test.mjs:4:1',
  'exit=0',
];
const carried = (fields = {}) =>
  record({
    command: 'node --test scripts/ci/sample.test.mjs',
    observedResult: 'suite passes `ℹ pass 2`',
    outputPaths: ['logs/carried.log'],
    carriedFrom: PRODUCED,
    ...fields,
  });
const producedRound = (patch = {}) => ({
  header: HEADER_BEFORE,
  commands: ['node --test scripts/ci/sample.test.mjs'],
  commandsActuallyRun: [
    {
      runner: 'parent',
      exit: 0,
      observedResult: 'suite passes `ℹ pass 2`',
      environment: 'node v24',
      outputPaths: ['logs/carried.log'],
    },
  ],
  outputDigests: { 'logs/carried.log': { produced: OUTPUT_DIGEST, current: OUTPUT_DIGEST } },
  roundDiff: [{ path: 'docs/note.md', created: false, deleted: false }],
  ...patch,
});
// A repository with the carried log (made in round PRODUCED), tracked scripts and a carry basis.
function carryRoot(
  records,
  { basis = { [PRODUCED]: producedRound() }, scripts = {}, logHeader = HEADER_BEFORE } = {},
) {
  const root = fixture({ runner: 'parent', records });
  writeFileSync(resolve(root, 'logs/carried.log'), `${[logHeader, ...CARRY_LOG].join('\n')}\n`);
  mkdirSync(resolve(root, 'scripts'));
  mkdirSync(resolve(root, 'docs'));
  writeFileSync(resolve(root, 'docs/note.md'), '# note\n');
  writeFileSync(resolve(root, 'scripts/plain.mjs'), 'export const unrelated = true;\n');
  for (const [path, text] of Object.entries(scripts)) writeFileSync(resolve(root, path), text);
  execFileSync('git', ['add', '.'], { cwd: root });
  if (basis !== null)
    writeFileSync(
      resolve(root, 'basis.json'),
      JSON.stringify({ schema: 'claude-review-carry-basis/v1', rounds: basis }),
    );
  return root;
}
const carryCheck = (root, extra = ['--carry-basis', 'basis.json']) =>
  run(['--json', '--evidence', 'evidence.json', '--header', HEADER, ...extra], root);
const carryKinds = (out) => json(out).violations.map(({ kind }) => kind);

test('a carried record that meets C1 to C5 has no violation and an uncarried record keeps its rules (OSS-RL P5 RED 3)', () => {
  const root = carryRoot([carried(), record()]);
  const { code, out } = carryCheck(root);
  assert.equal(code, 0, out);
  assert.deepEqual(json(out).violations, []);
  // The carried record still needs this round's digest; its log keeps the producing round's header.
  const wrongDigest = carryCheck(carryRoot([carried({ sourceDigest: DIGEST_BEFORE })]));
  assert.deepEqual(carryKinds(wrongDigest.out), ['digest-mismatch']);
});

test('C1: a carried record without a basis or whose round the basis lacks is carry-basis-missing (OSS-RL P5 RED 3·8)', () => {
  // RED 8: the Codex path runs the check without --carry-basis.
  const without = carryCheck(carryRoot([carried()], { basis: null }), []);
  assert.equal(without.code, 1, without.out);
  assert.deepEqual(carryKinds(without.out), ['carry-basis-missing']);
  const other = carryCheck(carryRoot([carried()], { basis: { [OTHER_ROUND]: producedRound() } }));
  assert.equal(other.code, 1, other.out);
  assert.deepEqual(carryKinds(other.out), ['carry-basis-missing']);
});

test('C2: a carried record that differs from the producing round runner file or whose output changed is carried-record-mismatch (OSS-RL P5 RED 3)', () => {
  const run1 = producedRound().commandsActuallyRun[0];
  for (const [label, records, round] of [
    ['no runner file record of that name', [carried({ label: 'renamed' })], producedRound()],
    ['exit', [carried({ exit: 1 })], producedRound()],
    ['observedResult', [carried({ observedResult: 'suite passes `ℹ tests 2`' })], producedRound()],
    ['environment', [carried({ environment: 'node v26' })], producedRound()],
    [
      'outputPaths',
      [carried()],
      producedRound({ commandsActuallyRun: [{ ...run1, outputPaths: ['logs/other.log'] }] }),
    ],
    ['purpose and expectedExit', [carried({ purpose: 'red', expectedExit: 1 })], producedRound()],
    [
      'purpose only',
      [carried({ expectedExit: 1 })],
      producedRound({ commandsActuallyRun: [{ ...run1, purpose: 'red', expectedExit: 1 }] }),
    ],
    [
      'expectedExit',
      [carried({ purpose: 'red', expectedExit: 1, exit: 0 })],
      producedRound({
        commandsActuallyRun: [{ ...run1, purpose: 'red', expectedExit: 2 }],
      }),
    ],
    [
      'a log line changed after the producing round',
      [carried()],
      producedRound({
        outputDigests: {
          'logs/carried.log': { produced: OUTPUT_DIGEST, current: `sha256:${'8'.repeat(64)}` },
        },
      }),
    ],
    [
      'an output the producing round did not bind',
      [carried()],
      producedRound({ outputDigests: {} }),
    ],
  ]) {
    const { code, out } = carryCheck(carryRoot(records, { basis: { [PRODUCED]: round } }));
    assert.equal(code, 1, `${label}: ${out}`);
    assert.ok(carryKinds(out).includes('carried-record-mismatch'), `${label}: ${out}`);
  }
});

test('C3: a carried log whose first line is not the producing round header is carried-header-mismatch (OSS-RL P5 RED 3)', () => {
  // The log was made in another round.
  const other = carryCheck(carryRoot([carried()], { logHeader: HEADER_OTHER }));
  assert.equal(other.code, 1, other.out);
  assert.deepEqual(carryKinds(other.out), ['carried-header-mismatch']);
  // carriedFrom names a round that did not make the log.
  const notProducer = carryCheck(
    carryRoot([carried({ carriedFrom: OTHER_ROUND })], {
      basis: {
        [OTHER_ROUND]: producedRound({ header: HEADER_OTHER }),
      },
    }),
  );
  assert.equal(notProducer.code, 1, notProducer.out);
  assert.deepEqual(carryKinds(notProducer.out), ['carried-header-mismatch']);
  // The log starts with this round's header: it was run again, not carried.
  const thisRound = carryCheck(carryRoot([carried()], { logHeader: HEADER }));
  assert.equal(thisRound.code, 1, thisRound.out);
  assert.deepEqual(carryKinds(thisRound.out), ['carried-header-mismatch']);
});

test('C4: a round diff with a non-.md path, a new .md or a removed .md is carry-round-diff-not-docs (OSS-RL P5 RED 3)', () => {
  for (const [label, roundDiff] of [
    ['a .json path', [{ path: 'scripts/fixture.json', created: false, deleted: false }]],
    ['a new .md', [{ path: 'docs/new.md', created: true, deleted: false }]],
    ['a removed .md', [{ path: 'docs/gone.md', created: false, deleted: true }]],
  ]) {
    const { code, out } = carryCheck(
      carryRoot([carried()], { basis: { [PRODUCED]: producedRound({ roundDiff }) } }),
    );
    assert.equal(code, 1, `${label}: ${out}`);
    assert.deepEqual(carryKinds(out), ['carry-round-diff-not-docs'], label);
  }
});

test('C5: a tracked scripts file naming a changed document by path or file name is carry-doc-referenced (OSS-RL P5 RED 3)', () => {
  for (const [label, scripts] of [
    ['path', { 'scripts/reads-path.mjs': "readFileSync('docs/note.md');\n" }],
    ['file name', { 'scripts/reads-name.mjs': "const name = 'note.md';\n" }],
  ]) {
    const { code, out } = carryCheck(carryRoot([carried()], { scripts }));
    assert.equal(code, 1, `${label}: ${out}`);
    const [violation] = json(out).violations;
    assert.equal(violation.kind, 'carry-doc-referenced', label);
    assert.match(violation.detail, /docs\/note\.md/u, label);
  }
});

// OSS-RL P5 RED 5 (the comparison unit): the confirm run of each carried record must exist under the same record name,
// pass this round's runner record check, keep the exit, hold every carried fragment and the same test result lines
// (name lines with durations masked and the summary counts); lines outside that unit are not compared.
const CARRY_RECORD = {
  schema: 'claude-review-carry/v1',
  reviewId: 'bbbbbbbb-22222222',
  header: HEADER,
  confirmPath: 'confirm/evidence.json',
  records: [
    {
      recordName: 'node --test scripts/ci/sample.test.mjs',
      carriedFrom: PRODUCED,
      exit: 0,
      observedResult: 'suite passes `ℹ pass 2`',
      outputPaths: ['logs/carried.log'],
    },
  ],
};
function confirmRoot({ lines = CARRY_LOG, header = HEADER, confirm = {}, carry = {} } = {}) {
  const root = carryRoot([carried()]);
  mkdirSync(resolve(root, 'confirm'));
  writeFileSync(resolve(root, 'logs/confirm.log'), `${[header, ...lines].join('\n')}\n`);
  writeFileSync(
    resolve(root, 'carry.json'),
    JSON.stringify({ ...CARRY_RECORD, records: [{ ...CARRY_RECORD.records[0], ...carry }] }),
  );
  writeFileSync(
    resolve(root, 'confirm/evidence.json'),
    JSON.stringify({
      runner: 'parent',
      records: [
        record({
          command: 'node --test scripts/ci/sample.test.mjs',
          observedResult: 'suite passes `ℹ pass 2`',
          outputPaths: ['logs/confirm.log'],
          ...confirm,
        }),
      ],
    }),
  );
  return root;
}
const confirmCheck = (root) =>
  run(
    [
      '--json',
      '--confirm',
      'carry.json',
      '--evidence',
      'confirm/evidence.json',
      '--header',
      HEADER,
    ],
    root,
  );
const reasonsOf = (out) => json(out).reasons;
const replaced = (from, to) => CARRY_LOG.map((line) => (line === from ? to : line));

test('the confirm comparison has no reason when only times, stack lines or nothing differ (OSS-RL P5 RED 5)', () => {
  for (const [label, lines] of [
    ['all the same', CARRY_LOG],
    [
      'times only',
      replaced('✔ alpha works (1.25ms)', '✔ alpha works (9.5ms)').map((line) =>
        line === 'ℹ duration_ms 12.5' ? 'ℹ duration_ms 40.1' : line,
      ),
    ],
    [
      'stack trace clone path only',
      replaced(
        '    at file:///tmp/clone-1/scripts/ci/sample.test.mjs:4:1',
        '    at file:///tmp/clone-2/scripts/ci/sample.test.mjs:4:1',
      ),
    ],
  ]) {
    const { code, out } = confirmCheck(confirmRoot({ lines }));
    assert.equal(code, 0, `${label}: ${out}`);
    assert.deepEqual(reasonsOf(out), [], label);
  }
});

test('the confirm comparison names the carried record that is missing or differs (OSS-RL P5 RED 5)', () => {
  const name = 'node --test scripts/ci/sample.test.mjs';
  for (const [label, options, reason] of [
    [
      'no confirm record of that name',
      { confirm: { label: 'other run' } },
      `carry-confirm-missing: ${name}`,
    ],
    [
      'exit differs',
      { confirm: { exit: 1 }, lines: replaced('exit=0', 'exit=1') },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      'a carried fragment is not in the confirm log',
      {
        lines: replaced('ℹ pass 2', 'ℹ pass 1'),
        confirm: { observedResult: 'suite passes `ℹ pass 1`' },
      },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      // Only the fragment differs: the test result lines and the exit are the same.
      'a carried fragment on a line outside the test result lines is not in the confirm log',
      {
        lines: replaced(
          '$ node --test scripts/ci/sample.test.mjs',
          '$ node --test scripts/ci/other.test.mjs',
        ),
        carry: { observedResult: 'suite runs `--test scripts/ci/sample.test.mjs`' },
      },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      'a test turns from pass to fail',
      { lines: replaced('✔ beta works (3ms)', '✖ beta works (3ms)') },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      'a test name changes',
      { lines: replaced('✔ beta works (3ms)', '✔ beta renamed (3ms)') },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      'a summary count differs',
      { lines: replaced('ℹ suites 0', 'ℹ suites 1') },
      `carry-confirm-mismatch: ${name}`,
    ],
    [
      'the confirm log does not start with this round header',
      { header: HEADER_BEFORE },
      `carry-confirm-mismatch: ${name}`,
    ],
  ]) {
    const { code, out } = confirmCheck(confirmRoot(options));
    assert.equal(code, 1, `${label}: ${out}`);
    assert.ok(reasonsOf(out)?.includes(reason), `${label}: ${out}`);
  }
});

// Operator sweep: the carry checks of each record and round, and the confirm comparison of each carried record.
test('C1: a carriedFrom that is no review id is invalid-record and a basis round that is no object is carry-basis-missing (OSS-RL P5 RED 3)', () => {
  const notId = carryCheck(carryRoot([carried({ carriedFrom: 'round-one' })]));
  assert.equal(notId.code, 1, notId.out);
  assert.deepEqual(carryKinds(notId.out), ['invalid-record']);
  for (const value of [null, 'round', true]) {
    const { code, out } = carryCheck(carryRoot([carried()], { basis: { [PRODUCED]: value } }));
    assert.equal(code, 1, `${value}: ${out}`);
    assert.deepEqual(carryKinds(out), ['carry-basis-missing'], String(value));
  }
});

test('C5: every changed document of the round diff is looked up, and the detail names the scripts file (OSS-RL P5 RED 3)', () => {
  const roundDiff = [
    { path: 'docs/note.md', created: false, deleted: false },
    { path: 'docs/named.md', created: false, deleted: false },
  ];
  const root = carryRoot([carried()], {
    basis: { [PRODUCED]: producedRound({ roundDiff }) },
    scripts: { 'scripts/reads-named.mjs': "const name = 'named.md';\n" },
  });
  writeFileSync(resolve(root, 'docs/named.md'), '# named\n');
  const { code, out } = carryCheck(root);
  assert.equal(code, 1, out);
  const violations = json(out).violations;
  assert.deepEqual(
    violations.map(({ kind, path }) => [kind, path]),
    [['carry-doc-referenced', 'docs/named.md']],
  );
  assert.equal(
    violations[0].detail,
    'docs/named.md is named by scripts/reads-named.mjs: a check reading it may change',
  );
});

// A confirm repository with several carried records and confirm records, each with its own log lines.
function confirmRootOf({ carriedRecords, confirmRecords, logs }) {
  const root = carryRoot([carried()]);
  mkdirSync(resolve(root, 'confirm'));
  for (const [path, lines] of Object.entries(logs))
    writeFileSync(resolve(root, path), `${lines.join('\n')}\n`);
  writeFileSync(
    resolve(root, 'carry.json'),
    JSON.stringify({ ...CARRY_RECORD, records: carriedRecords }),
  );
  writeFileSync(
    resolve(root, 'confirm/evidence.json'),
    JSON.stringify({ runner: 'parent', records: confirmRecords }),
  );
  return root;
}
const carriedEntry = (name, fields = {}) => ({
  recordName: name,
  carriedFrom: PRODUCED,
  exit: 0,
  observedResult: 'suite passes `ℹ pass 2`',
  outputPaths: ['logs/carried.log'],
  ...fields,
});
const confirmEntry = (name, fields = {}) =>
  record({
    command: name,
    observedResult: 'suite passes `ℹ pass 2`',
    outputPaths: ['logs/confirm.log'],
    ...fields,
  });

const TWO_FRAGMENTS = 'suite passes `ℹ pass 2` and runs `--test scripts/ci/sample.test.mjs`';
test('the confirm comparison goes on after a missing or unreadable carried record and needs every carried fragment (OSS-RL P5 RED 5)', () => {
  const [first, second, third] = ['node --test a.mjs', 'node --test b.mjs', 'node --test c.mjs'];
  const root = confirmRootOf({
    carriedRecords: [
      carriedEntry(first),
      carriedEntry(second, { outputPaths: ['logs/removed.log'] }),
      carriedEntry(third, { observedResult: TWO_FRAGMENTS }),
    ],
    confirmRecords: [confirmEntry(second), confirmEntry(third)],
    // Only the second fragment's line differs: the test result lines and the exit are the same.
    logs: {
      'logs/confirm.log': [
        HEADER,
        ...replaced(
          '$ node --test scripts/ci/sample.test.mjs',
          '$ node --test scripts/ci/other.test.mjs',
        ),
      ],
    },
  });
  const { code, out } = confirmCheck(root);
  assert.equal(code, 1, out);
  assert.deepEqual(reasonsOf(out).sort(), [
    `carry-confirm-mismatch: ${second}`,
    `carry-confirm-mismatch: ${third}`,
    `carry-confirm-missing: ${first}`,
  ]);
  // Every fragment holds and the result unit is the same: the two fragments alone pass.
  const both = confirmRootOf({
    carriedRecords: [carriedEntry(third, { observedResult: TWO_FRAGMENTS })],
    confirmRecords: [confirmEntry(third)],
    logs: { 'logs/confirm.log': [HEADER, ...CARRY_LOG] },
  });
  assert.deepEqual(reasonsOf(confirmCheck(both).out), []);
});

test('the confirm result unit reads text outputs only and leaves out digest lines (OSS-RL P5 RED 5)', () => {
  const name = 'node --test scripts/ci/sample.test.mjs';
  // A JSON output first: it is no text output, so its lines are not compared and the log after it is.
  const withJson = confirmRootOf({
    carriedRecords: [carriedEntry(name)],
    confirmRecords: [confirmEntry(name, { outputPaths: ['logs/report.json', 'logs/confirm.log'] })],
    logs: {
      'logs/report.json': ['{', '✔ only in the report', 'ℹ pass 9', '}'],
      'logs/confirm.log': [HEADER, ...CARRY_LOG],
    },
  });
  const json1 = confirmCheck(withJson);
  assert.equal(json1.code, 0, json1.out);
  assert.deepEqual(reasonsOf(json1.out), []);
  // A carried fragment that the confirm log holds only on a digest line is not in the result unit.
  const digestOnly = confirmRootOf({
    carriedRecords: [carriedEntry(name, { observedResult: 'suite passes `marker-7`' })],
    confirmRecords: [confirmEntry(name)],
    logs: {
      'logs/confirm.log': [HEADER, ...CARRY_LOG, `marker-7 sha256:${'5'.repeat(64)}`],
    },
  });
  writeFileSync(
    resolve(digestOnly, 'logs/carried.log'),
    `${[HEADER_BEFORE, ...CARRY_LOG, 'marker-7 done'].join('\n')}\n`,
  );
  assert.ok(reasonsOf(confirmCheck(digestOnly).out).includes(`carry-confirm-mismatch: ${name}`));
  // A confirm record whose command is no string is named by its index in the reason of its violation.
  const unnamed = confirmRootOf({
    carriedRecords: [carriedEntry(name)],
    confirmRecords: [confirmEntry(5, { exit: 1 })],
    logs: { 'logs/confirm.log': [HEADER, ...CARRY_LOG] },
  });
  assert.deepEqual(reasonsOf(confirmCheck(unnamed).out).sort(), [
    'carry-confirm-mismatch: record 0',
    `carry-confirm-missing: ${name}`,
  ]);
});

test('a carry basis or carry record of the wrong shape is an input error (exit 2) (OSS-RL P5 RED 3·5)', () => {
  const basisRoot = (value) => {
    const root = carryRoot([carried()]);
    writeFileSync(resolve(root, 'basis.json'), JSON.stringify(value));
    return root;
  };
  for (const [label, value] of [
    ['another schema', { schema: 'claude-review-carry-basis/v0', rounds: {} }],
    ['rounds is text', { schema: 'claude-review-carry-basis/v1', rounds: 'rounds' }],
  ]) {
    const { code, err } = carryCheck(basisRoot(value));
    assert.equal(code, 2, label);
    assert.match(err, /a carry basis is/u, label);
  }
  for (const [label, value] of [
    ['another schema', { ...CARRY_RECORD, schema: 'claude-review-carry/v0' }],
    ['records is no array', { ...CARRY_RECORD, records: { recordName: 'x' } }],
    ['no records', { ...CARRY_RECORD, records: [] }],
    ['a record without a name', { ...CARRY_RECORD, records: [CARRY_RECORD.records[0], {}] }],
  ]) {
    const root = confirmRoot();
    writeFileSync(resolve(root, 'carry.json'), JSON.stringify(value));
    const { code, err } = confirmCheck(root);
    assert.equal(code, 2, label);
    assert.match(err, /a carry record is/u, label);
  }
});

// KNU-CFG 14③ goal 1 (S195): a record output that is an evidence-selector run plan has its `gaps` rows compared with
// the runner evidence top-level `gaps[]` (same `check`, `reason` and `receiver`).
const PLAN_GAPS = [
  {
    check: 'scripts/ci/agents/common/slow.test.mjs',
    reason: 'selected (R1) but past the local limit of 480s (4-lane estimate)',
    receiver: 'ci',
  },
  {
    check:
      '2 target tests the selector did not select (list plan/run-plan.unselected-post-run.txt)',
    reason: 'no selection rule (R1-R4) took them from the read index of base 0123456789ab',
    receiver: 'post-run',
  },
];
const planRecord = (outputPaths = ['plan/run-plan.json']) =>
  record({
    command:
      'node scripts/htyc.mjs common:evidence-selector plan --base 0123456 --out plan/run-plan.json',
    outputPaths,
    observedResult: undefined,
  });

function planCheck({
  gaps,
  plan = { schema: 'evidence-selector-run-plan/v1', mode: 'select', gaps: PLAN_GAPS },
  records,
}) {
  const root = fixture({
    runner: 'parent',
    records: records ?? [record(), planRecord()],
    ...(gaps === undefined ? {} : { gaps }),
  });
  mkdirSync(resolve(root, 'plan'));
  writeFileSync(
    resolve(root, 'plan/run-plan.json'),
    typeof plan === 'string' ? plan : JSON.stringify(plan),
  );
  return run(['--json', '--evidence', 'evidence.json', '--header', HEADER], root);
}

test('a run plan gaps row missing from the evidence gaps[] is run-plan-gap-missing (KNU-CFG 14③ goal 1)', () => {
  const one = planCheck({ gaps: [PLAN_GAPS[0]] });
  assert.deepEqual(
    json(one.out).violations.map(({ record: index, kind, path, check }) => [
      index,
      kind,
      path,
      check,
    ]),
    [[1, 'run-plan-gap-missing', 'plan/run-plan.json', PLAN_GAPS[1].check]],
  );
  assert.equal(one.code, 1);
  const none = planCheck({});
  assert.deepEqual(
    json(none.out).violations.map(({ kind, check }) => [kind, check]),
    PLAN_GAPS.map(({ check }) => ['run-plan-gap-missing', check]),
  );
  assert.equal(none.code, 1);
});

test('a run plan gaps row whose receiver or reason differs in the evidence is run-plan-gap-missing (KNU-CFG 14③ goal 1)', () => {
  for (const [label, changed] of [
    ['receiver', { ...PLAN_GAPS[1], receiver: 'ci' }],
    ['reason', { ...PLAN_GAPS[1], reason: 'past the limit' }],
    ['check', { ...PLAN_GAPS[1], check: 'other.test.mjs' }],
  ]) {
    const { code, out } = planCheck({ gaps: [PLAN_GAPS[0], changed] });
    assert.deepEqual(
      json(out).violations.map(({ kind, check }) => [kind, check]),
      [['run-plan-gap-missing', PLAN_GAPS[1].check]],
      label,
    );
    assert.equal(code, 1, label);
  }
});

test('evidence that copies every run plan gaps row, or adds its own, passes (KNU-CFG 14③ goal 1 control)', () => {
  for (const [label, gaps] of [
    ['same rows', PLAN_GAPS],
    ['other order', [...PLAN_GAPS].reverse()],
    [
      'an evidence-only row',
      [
        ...PLAN_GAPS,
        { check: 'mutation sweep', reason: 'runs after review', receiver: 'post-run' },
      ],
    ],
    ['extra fields', PLAN_GAPS.map((gap) => ({ ...gap, note: 'copied' }))],
    ['rows that are not objects beside them', [null, 'ci', ...PLAN_GAPS]],
  ]) {
    const { code, out } = planCheck({ gaps });
    assert.deepEqual(json(out).violations, [], label);
    assert.equal(code, 0, label);
  }
});

test('a run plan that two records point at reports each missing gaps row once (KNU-CFG 14③ goal 1)', () => {
  for (const [label, second] of [
    ['same path', 'plan/run-plan.json'],
    ['same file by another path', './plan/run-plan.json'],
  ]) {
    const { code, out } = planCheck({
      gaps: [PLAN_GAPS[0]],
      records: [record(), planRecord(), planRecord([second])],
    });
    assert.deepEqual(
      json(out).violations.map(({ record: index, kind, check }) => [index, kind, check]),
      [[1, 'run-plan-gap-missing', PLAN_GAPS[1].check]],
      label,
    );
    assert.equal(code, 1, label);
  }
});

test('evidence without a record pointing at a run plan keeps its judgment (KNU-CFG 14③ goal 1 control)', () => {
  for (const [label, options] of [
    ['no run plan record', { records: [record()] }],
    ['another schema', { plan: { schema: 'evidence-selector-shadow/v1', gaps: PLAN_GAPS } }],
    ['no schema', { plan: { gaps: PLAN_GAPS } }],
    ['not JSON', { plan: '{"schema": "evidence-selector-run-plan/v1", "gaps": [' }],
    ['a full plan', { plan: { schema: 'evidence-selector-run-plan/v1', mode: 'full', gaps: [] } }],
    ['a text output of the plan path', { records: [record(), planRecord(['logs/run.log'])] }],
  ]) {
    const { code, out } = planCheck(options);
    assert.deepEqual(json(out).violations, [], label);
    assert.equal(code, 0, label);
  }
});

// OSS-RL P8 8b R8b-4 (Q-POSTMERGE): the receiver of an evidence gaps row is one of the known values before the review is
// registered. The other rules of a row stay with the registration.
const GAP = { check: 'pnpm check', reason: 'the CI runs it', receiver: 'ci' };
const gapCheck = (gaps, argv = ['--json']) =>
  run(
    [...argv, '--evidence', 'evidence.json', '--header', HEADER],
    fixture({ runner: 'parent', records: [record()], gaps }),
  );
test('a gaps row of a receiver other than ci passes as it is (R8b-4, OSS-RL P12 R12-2)', () => {
  const known = gapCheck(
    ['post-run', 'post-merge', 'none'].map((receiver) => ({ ...GAP, receiver })),
  );
  assert.deepEqual(json(known.out).violations, [], 'R8b-4: these receivers pass');
  assert.equal(known.code, 0);
});

test('a gaps row whose receiver is no known value is gap-receiver-unknown (R8b-4)', () => {
  const rows = [
    { ...GAP, receiver: 'post-run' },
    { ...GAP, receiver: 'later' },
    { ...GAP, receiver: undefined },
  ];
  const unknown = gapCheck(rows);
  assert.equal(unknown.code, 1, 'R8b-4: an unknown receiver is refused before the registration');
  assert.deepEqual(
    json(unknown.out).violations.map(({ gap: index, kind, check: name }) => [index, kind, name]),
    [
      [1, 'gap-receiver-unknown', 'pnpm check'],
      [2, 'gap-receiver-unknown', 'pnpm check'],
    ],
  );
  assert.match(json(unknown.out).violations[0].detail, /"later".*ci, post-run, post-merge, none/u);
  assert.equal(json(unknown.out).summary.violations, 2);
  assert.match(gapCheck(rows, []).out, /^gaps\[1\]\tgap-receiver-unknown\t\t/mu);
});

// OSS-RL P12 R12-2: a ci row passes only when the CI plan of this change runs its check: every name in its `targets` is
// in the CI target list (evidence-selector ci-targets) a record of this round points at.
const CI_SCHEMA = 'evidence-selector-ci-targets/v1';
const CI_LIST = ['api:ci:check', 'web:ci:check', 'web:ci:test'];
const CI_GAP = { check: 'web unit', reason: 'the CI runs it', receiver: 'ci' };
const ciRecord = (path, fields = {}) =>
  record({
    command: `node scripts/htyc.mjs common:evidence-selector ci-targets --base dev --out ${path}`,
    outputPaths: [path],
    observedResult: undefined,
    ...fields,
  });
function ciCheck({ gaps, lists = [CI_LIST], schema = CI_SCHEMA, records = [], plan, argv }) {
  const root = fixture({
    runner: 'parent',
    gaps,
    records: [
      record(),
      ...lists.map((_, index) => ciRecord(`ci/${index}.json`)),
      ...(plan === undefined ? [] : [planRecord()]),
      ...records,
    ],
  });
  for (const directory of ['ci', 'plan']) mkdirSync(resolve(root, directory));
  lists.forEach((targets, index) =>
    writeFileSync(resolve(root, `ci/${index}.json`), JSON.stringify({ schema, targets })),
  );
  writeFileSync(
    resolve(root, 'plan/run-plan.json'),
    JSON.stringify({ schema: 'evidence-selector-run-plan/v1', gaps: plan ?? [] }),
  );
  return run([...(argv ?? ['--json']), '--evidence', 'evidence.json', '--header', HEADER], root);
}
const ciKinds = (options, name) => {
  const { code, out } = ciCheck(options);
  const found = json(out).violations.map(({ gap, kind, check: of }) => [gap, kind, of]);
  assert.equal(code, found.length ? 1 : 0, name);
  return found;
};

test('a ci gaps row passes only when every target it names is in the CI target list (OSS-RL P12 R12-2)', () => {
  const row = (targets) => ({ ...CI_GAP, ...(targets === undefined ? {} : { targets }) });
  for (const [name, targets, kind] of [
    ['a listed name', ['web:ci:test'], null],
    ['two listed names', ['web:ci:test', 'api:ci:check'], null],
    ['a name that is not listed', ['web:ci:e2e'], 'ci-target-unknown'],
    ['one of two names not listed', ['web:ci:test', 'web:ci:e2e'], 'ci-target-unknown'],
    ['no targets', undefined, 'ci-targets-missing'],
    ['an empty list', [], 'ci-targets-missing'],
    ['a text', 'web:ci:test', 'ci-targets-missing'],
  ])
    assert.deepEqual(
      ciKinds({ gaps: [row(targets)] }, name),
      kind ? [[0, kind, 'web unit']] : [],
      `R12-2: ${name}`,
    );
});

test('the violation of a ci gaps row shows the names to choose from (OSS-RL P12 R12-2)', () => {
  const detail = (options) => json(ciCheck(options).out).violations[0]?.detail ?? '';
  const unknown = detail({ gaps: [{ ...CI_GAP, targets: ['web:ci:test', 'web:ci:e2e'] }] });
  assert.match(unknown, /web unit: .*web:ci:e2e/u, 'R12-2: the name that is not listed');
  // The names of the same project come first.
  assert.match(unknown, /web:ci:check, web:ci:test, api:ci:check/u, 'R12-2: the listed names');
  assert.match(detail({ gaps: [CI_GAP] }), /api:ci:check, web:ci:check, web:ci:test/u);
  const many = Array.from({ length: 60 }, (_, index) => `p${String(index).padStart(2, '0')}:t`);
  const cut = detail({ gaps: [{ ...CI_GAP, targets: ['p59:none'] }], lists: [many] });
  assert.match(cut, /p59:t, p00:t/u, 'R12-2: the project of the wrong name is not cut');
  assert.match(cut, /20 more in ci\/0\.json/u, 'R12-2: a long list is cut and names its file');
  const listed = (count) => detail({ gaps: [CI_GAP], lists: [many.slice(0, count)] });
  assert.match(listed(40), /p39:t; a check/u, 'R12-2: a list of the limit is whole');
  assert.match(listed(41), /p39:t and 1 more in ci\/0\.json; /u, 'R12-2: one name over the limit');
  assert.match(
    ciCheck({ gaps: [CI_GAP], argv: [] }).out,
    /^gaps\[0\]\tci-targets-missing\t\tweb unit: /mu,
    'R12-2: the text output',
  );
});

test('a ci gaps row needs a CI target list of this round (OSS-RL P12 R12-2)', () => {
  const gaps = [{ ...CI_GAP, targets: ['web:ci:test'] }];
  const missing = [[0, 'ci-list-missing', 'web unit']];
  assert.deepEqual(ciKinds({ gaps, lists: [] }), missing, 'R12-2: no list');
  assert.deepEqual(ciKinds({ gaps, schema: 'other/v1' }), missing, 'R12-2: another schema');
  assert.deepEqual(ciKinds({ gaps, lists: ['web:ci:test'] }), missing, 'R12-2: no names in it');
  // The list of a carried record is the one of an earlier commit.
  const root = fixture({
    runner: 'parent',
    gaps,
    records: [record(), ciRecord('ci/0.json', { carriedFrom: '48312215-a69789d4' })],
  });
  mkdirSync(resolve(root, 'ci'));
  writeFileSync(
    resolve(root, 'ci/0.json'),
    JSON.stringify({ schema: CI_SCHEMA, targets: CI_LIST }),
  );
  const carried = run(['--json', '--evidence', 'evidence.json', '--header', HEADER], root);
  assert.ok(
    json(carried.out).violations.some(({ kind }) => kind === 'ci-list-missing'),
    'R12-2: a carried list',
  );
  // With two lists a name has to be in both.
  assert.deepEqual(
    ciKinds({ gaps, lists: [CI_LIST, ['api:ci:check']] }),
    [[0, 'ci-target-unknown', 'web unit']],
    'R12-2: two lists',
  );
  assert.deepEqual(ciKinds({ gaps, lists: [CI_LIST, ['web:ci:test']] }), []);
  // The CI of a change can run no target: the list is there and has no name to choose.
  assert.deepEqual(
    ciKinds({ gaps, lists: [[]] }),
    [[0, 'ci-target-unknown', 'web unit']],
    'R12-2: a list without a name',
  );
  assert.match(
    json(ciCheck({ gaps, lists: [[]] }).out).violations[0].detail,
    /it runs no target; /u,
    'R12-2: what a list without a name says',
  );
  assert.deepEqual(ciKinds({ gaps: [CI_GAP], lists: [[]] }), [
    [0, 'ci-targets-missing', 'web unit'],
  ]);
});

test('a ci gaps row of the run plan needs no targets, any other ci row does (OSS-RL P12 R12-2)', () => {
  assert.deepEqual(ciKinds({ gaps: PLAN_GAPS, plan: PLAN_GAPS, lists: [] }), []);
  // A reworded copy is the run plan comparison's: one violation, for the row that is missing.
  assert.deepEqual(
    ciKinds({ gaps: [{ ...PLAN_GAPS[0], reason: 'late' }, PLAN_GAPS[1]], plan: PLAN_GAPS }),
    [[undefined, 'run-plan-gap-missing', PLAN_GAPS[0].check]],
  );
  assert.deepEqual(
    ciKinds({ gaps: [...PLAN_GAPS, CI_GAP], plan: PLAN_GAPS }),
    [[2, 'ci-targets-missing', 'web unit']],
    'R12-2: a row the plan does not have',
  );
  // The plan hands this check to a run after the review: a second row cannot say that the CI runs it.
  assert.deepEqual(
    ciKinds({ gaps: [...PLAN_GAPS, { ...PLAN_GAPS[1], receiver: 'ci' }], plan: PLAN_GAPS }),
    [[2, 'ci-targets-missing', PLAN_GAPS[1].check]],
    'R12-2: a post-run check of the plan',
  );
  // Rows that are no objects are left to the registration, and those of a run plan are no rows.
  assert.deepEqual(ciKinds({ gaps: [null, 'ci'] }), []);
  assert.deepEqual(
    ciKinds({ gaps: [CI_GAP], plan: [null, 'web unit'] }),
    [[0, 'ci-targets-missing', 'web unit']],
    'R12-2: run plan rows that are no objects',
  );
});

// The registration checks the whole evidence, with the records of an earlier round in it: the run plan of such a record
// still speaks for the rows the evidence copies from it.
test('a ci gaps row of a carried run plan passes in the evidence of the registration (OSS-RL P12 R12-2)', () => {
  const outputPaths = ['logs/carried.log', 'plan/run-plan.json'];
  const [produced] = producedRound().commandsActuallyRun;
  const digests = { produced: OUTPUT_DIGEST, current: OUTPUT_DIGEST };
  const round = producedRound({
    commandsActuallyRun: [{ ...produced, outputPaths }],
    outputDigests: Object.fromEntries(outputPaths.map((path) => [path, digests])),
  });
  const kindsOf = (gaps) => {
    const records = [carried({ outputPaths }), record()];
    const root = carryRoot(records, { basis: { [PRODUCED]: round } });
    mkdirSync(resolve(root, 'plan'));
    writeFileSync(
      resolve(root, 'plan/run-plan.json'),
      JSON.stringify({ schema: 'evidence-selector-run-plan/v1', gaps: PLAN_GAPS }),
    );
    writeFileSync(
      resolve(root, 'evidence.json'),
      JSON.stringify({ runner: 'parent', records, gaps }),
    );
    return json(carryCheck(root).out).violations.map(({ kind, check: of }) => [kind, of]);
  };
  assert.deepEqual(kindsOf(PLAN_GAPS), [], 'R12-2: the rows of the carried run plan');
  assert.deepEqual(
    kindsOf([...PLAN_GAPS, CI_GAP]),
    [['ci-targets-missing', 'web unit']],
    'R12-2: a row the carried run plan does not have',
  );
});

test('the confirm comparison names a gaps row with an unknown receiver (R8b-4)', () => {
  const root = confirmRoot();
  const path = resolve(root, 'confirm/evidence.json');
  const evidence = JSON.parse(readFileSync(path, 'utf8'));
  evidence.gaps = [{ check: 'pnpm check', reason: 'the CI runs it', receiver: 'later' }];
  writeFileSync(path, JSON.stringify(evidence));
  const { code, out } = confirmCheck(root);
  assert.equal(code, 1, 'R8b-4: the confirm evidence is checked too');
  assert.deepEqual(json(out).reasons, ['carry-confirm-mismatch: gaps[0]']);
});

// OSS-RL P13 R13-1: a run plan and a CI target list are made for one commit (`head`). Those of another commit passed as
// long as their rows and names matched.
const OTHER_COMMIT = 'd'.repeat(40);
const RUN_PLAN = { schema: 'evidence-selector-run-plan/v1', gaps: [] };
const CI_TARGETS = { schema: CI_SCHEMA, targets: CI_LIST };
function commitAll(root) {
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
  git('add', '-A');
  git('commit', '-qm', 'base');
  return git('rev-parse', 'HEAD');
}
const writeJson = (root, path, value) => {
  mkdirSync(resolve(root, dirname(path)), { recursive: true });
  writeFileSync(resolve(root, path), JSON.stringify(value));
};
// Record 1 points at the run plan and record 2 at the CI target list, each made at `head` unless `heads` says otherwise.
function headCheck(heads, { committed = true, argv = ['--json'] } = {}) {
  const root = fixture({
    runner: 'parent',
    records: [record(), planRecord(), ciRecord('ci/0.json')],
  });
  const head = committed ? commitAll(root) : OTHER_COMMIT;
  writeJson(root, 'plan/run-plan.json', { ...RUN_PLAN, head, ...heads.plan });
  writeJson(root, 'ci/0.json', { ...CI_TARGETS, head, ...heads.list });
  const result = run([...argv, '--evidence', 'evidence.json', '--header', HEADER], root);
  return { ...result, head };
}
const placesOf = (found) => found.map(({ record: index, kind, path }) => [index, kind, path]);
const HEAD_FILES = [
  ['plan', 1, 'plan/run-plan.json'],
  ['list', 2, 'ci/0.json'],
];

test('a run plan or a CI target list of another commit is a violation (OSS-RL P13 R13-1)', () => {
  for (const [name, index, path] of HEAD_FILES) {
    const { code, out, head } = headCheck({ [name]: { head: OTHER_COMMIT } });
    const { violations, warnings } = json(out);
    assert.deepEqual(
      placesOf(violations),
      [[index, 'evidence-of-another-commit', path]],
      `R13-1: ${name} of another commit`,
    );
    assert.ok(
      [OTHER_COMMIT, head].every((commit) => violations[0].detail.includes(commit)),
      violations[0].detail,
    );
    assert.deepEqual(warnings, []);
    assert.equal(code, 1);
  }
  const both = headCheck({ plan: { head: OTHER_COMMIT }, list: { head: OTHER_COMMIT } });
  assert.deepEqual(
    json(both.out).violations.map(({ record: index }) => index),
    [1, 2],
  );
});

test('a run plan or a CI target list whose commit cannot be compared is a warning that keeps the exit (OSS-RL P13 R13-1)', () => {
  for (const [name, index, path] of HEAD_FILES)
    for (const head of [undefined, null, '', 7]) {
      const { code, out } = headCheck({ [name]: { head } });
      assert.deepEqual(
        placesOf(json(out).warnings),
        [[index, 'evidence-commit-unknown', path]],
        `R13-1: ${name} with head ${JSON.stringify(head)}`,
      );
      assert.match(json(out).warnings[0].detail, /does not name the commit/u);
      assert.deepEqual(json(out).violations, []);
      assert.equal(code, 0);
    }
  const none = headCheck({}, { committed: false });
  const { warnings } = json(none.out);
  assert.deepEqual(
    placesOf(warnings),
    HEAD_FILES.map(([, index, path]) => [index, 'evidence-commit-unknown', path]),
    'R13-1: a repository without a commit',
  );
  for (const { detail } of warnings) assert.match(detail, /^the HEAD of .+ cannot be read/u);
  assert.equal(none.code, 0);
  // The text output names the file: such a warning has no line.
  assert.match(
    headCheck({ plan: { head: undefined } }, { argv: [] }).out,
    /^record 1\twarning evidence-commit-unknown\tplan\/run-plan\.json\t\S/mu,
    'R13-1: the text output',
  );
});

test('a run plan and a CI target list of the HEAD commit pass (OSS-RL P13 R13-1 regression)', () => {
  const { code, out } = headCheck({});
  assert.deepEqual([json(out).violations, json(out).warnings], [[], []]);
  assert.equal(code, 0);
});

test('the commit of a carried run plan or CI target list is not compared (OSS-RL P13 R13-1)', () => {
  const outputPaths = ['logs/carried.log', 'plan/run-plan.json', 'ci/0.json'];
  const [produced] = producedRound().commandsActuallyRun;
  const digests = { produced: OUTPUT_DIGEST, current: OUTPUT_DIGEST };
  const round = producedRound({
    commandsActuallyRun: [{ ...produced, outputPaths }],
    outputDigests: Object.fromEntries(outputPaths.map((path) => [path, digests])),
  });
  const checked = (own) => {
    const root = carryRoot([carried({ outputPaths }), record(), ...own], {
      basis: { [PRODUCED]: round },
    });
    commitAll(root);
    writeJson(root, 'plan/run-plan.json', { ...RUN_PLAN, head: OTHER_COMMIT });
    writeJson(root, 'ci/0.json', CI_TARGETS);
    writeJson(root, 'ci/1.json', { ...CI_TARGETS, head: OTHER_COMMIT });
    return carryCheck(root);
  };
  const alone = checked([]);
  assert.deepEqual([json(alone.out).violations, json(alone.out).warnings], [[], []]);
  assert.equal(alone.code, 0);
  // A record of this round beside it is compared, under its own place in the evidence.
  assert.deepEqual(
    placesOf(json(checked([ciRecord('ci/1.json')]).out).violations),
    [[2, 'evidence-of-another-commit', 'ci/1.json']],
    'R13-1: a record of this round after a carried one',
  );
});

// S230: a runner that read `$?` too late wrote exit 0 for a step whose tool said it failed: `shasum` could not read a
// file, or a search ended with exit 2 (an error, not a zero hit).
const FAILURE_LINES = [
  '$ shasum -a 256 -c list.sha256',
  'a.json: OK',
  'shasum: WARNING: 1 listed file could not be read',
  '$ rg -n --glob x docs',
  'rg exit=2',
  'control git grep exit=128 label=base',
  'exit=0',
];
test('a tool failure line in the log of an exit 0 record is a warning that keeps the exit (S230)', () => {
  const checked = logCheck(FAILURE_LINES);
  assert.equal(checked.code, 0, checked.out);
  const result = json(checked.out);
  assert.deepEqual(result.violations, []);
  assert.deepEqual(
    result.warnings.map(({ record: index, kind, path, line }) => [index, kind, path, line]),
    [
      [0, 'failure-line-with-exit-0', 'logs/steps.log', 4],
      [0, 'failure-line-with-exit-0', 'logs/steps.log', 6],
      [0, 'failure-line-with-exit-0', 'logs/steps.log', 7],
    ],
    'S230: each failure line is named',
  );
  assert.match(result.warnings[0].detail, /shasum: WARNING: 1 listed file could not be read/u);
  assert.match(result.warnings[0].detail, /say in the log why the failure is expected$/u);
  const text = run(['--evidence', 'evidence.json', '--header', HEADER], checked.root);
  assert.match(
    text.out,
    /^record 0\twarning failure-line-with-exit-0\tlogs\/steps\.log:4\t/mu,
    'S230: the text output lists it',
  );
  for (const tool of ['sha256sum', 'sha1sum', 'md5sum'])
    assert.equal(
      json(logCheck([`${tool}: WARNING: 2 computed checksums did NOT match`, 'exit=0']).out)
        .warnings.length,
      1,
      `S230: ${tool}`,
    );
});

test('a failed record, a zero hit, another command and quoted text give no failure-line warning (S230)', () => {
  const failed = logCheck([...FAILURE_LINES.slice(0, -1), 'exit=1'], { exit: 1 });
  assert.deepEqual(json(failed.out).warnings, []);
  for (const line of [
    'control rg exit=0',
    'python exit=2',
    'the runner wrote rg exit=2 here',
    'a note: shasum: WARNING: 1 listed file could not be read',
    'shasum: WARNING: no list',
    'fatal: not a git repository',
  ])
    assert.deepEqual(json(logCheck([line, 'exit=0']).out).warnings, [], line);
});

test('a refused header and a refused first line say what is needed (S230)', () => {
  const { code, err } = run(
    ['--evidence', 'evidence.json', '--header', 'KNU review snapshot'],
    fixture({ runner: 'parent', records: [record()] }),
  );
  assert.equal(code, 2);
  assert.match(err, /\blogHeader\b/u, 'S230: the message names where the header comes from');
  const root = fixture({ runner: 'parent', records: [record({ outputPaths: ['logs/list.txt'] })] });
  writeFileSync(resolve(root, 'logs/list.txt'), 'scripts/a.test.mjs\n');
  const [violation] = json(checkJson(root).out).violations;
  assert.equal(violation.kind, 'header-mismatch');
  assert.match(violation.detail, /^first line is "scripts\/a\.test\.mjs"/u);
  assert.match(violation.detail, /\.txt/u, 'S230: a .txt output needs the header line too');
});
