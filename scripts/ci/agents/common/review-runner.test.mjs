import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';

import { main as checkRunnerLog } from '../../../agents/common/runner-log-check.mjs';

// OSS-RL P8 8b R8b-1: the declarative review runner. A spec names the steps; the runner writes one log per step and the
// runner evidence a review registers, and runs runner-log-check on it.
const tool = resolve(import.meta.dirname, '../../../agents/common/review-runner.mjs');
const DIGEST = `sha256:${'a'.repeat(64)}`;
const HEADER = `KNU review snapshot ${DIGEST}`;
const OTHER_DIGEST = `sha256:${'b'.repeat(64)}`;
const OTHER_HEADER = `KNU review snapshot ${OTHER_DIGEST}`;
const PLAN_SCHEMA = 'evidence-selector-run-plan/v1';
// A child `node --test` prints its report for a person only without the test runner's own context.
const { NODE_TEST_CONTEXT: _context, NODE_V8_COVERAGE: _coverage, ...ENV } = process.env;
const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { encoding: 'utf8' },
  ).trim();

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-runner-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'main');
  const files = {
    '.gitignore': '.artifacts/\n',
    'good.test.mjs': "import test from 'node:test';\ntest('good', () => {});\n",
    'bad.test.mjs':
      "import test from 'node:test';\ntest('bad', () => { throw new Error('bad'); });\n",
    'plan.mjs': [
      "import { writeFileSync } from 'node:fs';",
      'const [out, value] = process.argv.slice(2);',
      'writeFileSync(out, value);',
      "writeFileSync(out.replace('.json', '.closed.txt'), 'scripts/closed.test.mjs\\n');",
      "console.log('plan written');",
      '',
    ].join('\n'),
  };
  for (const [path, value] of Object.entries(files)) writeFileSync(join(root, path), value);
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  mkdirSync(join(root, '.artifacts'));
  return root;
}
const NODE_TEST = ['node', '--test', '--test-reporter=spec'];
const COUNTS = ['ℹ pass \\d+', 'ℹ fail \\d+'];
const good = (fields = {}) => ({
  id: 'good',
  command: [...NODE_TEST, 'good.test.mjs'],
  timeoutSeconds: 60,
  result: COUNTS,
  ...fields,
});
const red = (fields = {}) => ({
  ...good(),
  id: 'red',
  command: [...NODE_TEST, 'bad.test.mjs'],
  purpose: 'red',
  expectedExit: 1,
  ...fields,
});
const print = (id, words, fields = {}) => ({
  id,
  command: ['node', '-e', `console.log(${JSON.stringify(words)})`],
  timeoutSeconds: 60,
  result: [],
  ...fields,
});
const planStep = (value, fields = {}) => ({
  id: 'plan',
  command: ['node', 'plan.mjs', '{out}/run-plan.json', JSON.stringify(value)],
  timeoutSeconds: 60,
  result: ['plan written'],
  runPlan: '{out}/run-plan.json',
  ...fields,
});

function start(root, spec, { out = '.artifacts/r1', header = HEADER, env = ENV } = {}) {
  assert.ok(existsSync(tool), 'R8b-1: scripts/agents/common/review-runner.mjs is not there');
  writeFileSync(join(root, '.artifacts/spec.json'), JSON.stringify({ runner: 'parent', ...spec }));
  const child = spawn(
    process.execPath,
    [tool, '--spec', '.artifacts/spec.json', '--header', header, '--out', out],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const text = { stdout: '', stderr: '' };
  child.stdout.on('data', (data) => (text.stdout += data));
  child.stderr.on('data', (data) => (text.stderr += data));
  const read = (name) => {
    const path = join(root, out, name);
    return existsSync(path) ? readFileSync(path, 'utf8') : null;
  };
  const ended = once(child, 'close').then(([code]) => ({
    code,
    ...text,
    read,
    evidence: JSON.parse(read('runner-evidence.json')),
    problems: [...text.stdout.matchAll(/^problem (\S+ [^:]+):/gmu)].map(([, name]) => name),
  }));
  return { child, ended };
}
const run = (root, steps, { spec = {}, ...options } = {}) =>
  start(root, { steps, ...spec }, options).ended;
// runner-log-check on an evidence file, as a review registration runs it.
const logCheck = (root, path) => {
  const lines = [];
  const code = checkRunnerLog(['--json', '--evidence', path, '--header', HEADER], {
    cwd: root,
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
  });
  return { code, out: lines.join('\n') };
};

test('a passing step and a RED step give logs with header, node version and exit, and evidence runner-log-check takes (R8b-1)', async (t) => {
  const root = fixture(t);
  const result = await run(root, [good(), red({ label: 'at the base' })]);
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  for (const [id, exit] of [
    ['good', 0],
    ['red', 1],
  ]) {
    const lines = result.read(`${id}.log`).split('\n');
    assert.equal(lines[0], HEADER, id);
    assert.match(lines[1], /^v\d+\.\d+\.\d+$/u, id);
    assert.equal(
      lines[2],
      `$ node --test --test-reporter=spec ${id === 'good' ? 'good' : 'bad'}.test.mjs`,
    );
    assert.match(lines.at(-3), /^seconds=\d+$/u, id);
    assert.equal(lines.at(-2), `exit=${exit}`, id);
  }
  const [passed, failed] = result.evidence.records;
  assert.deepEqual(passed, {
    command: 'node --test --test-reporter=spec good.test.mjs',
    exit: 0,
    environment: passed.environment,
    observedResult: '`ℹ pass 1`, `ℹ fail 0`, `exit=0`',
    outputPaths: ['.artifacts/r1/good.log'],
    sourceDigest: DIGEST,
  });
  assert.match(passed.environment, /^node v\d+/u);
  assert.equal(failed.exit, 1);
  assert.equal(failed.purpose, 'red');
  assert.equal(failed.expectedExit, 1);
  assert.equal(failed.label, 'at the base');
  assert.equal(failed.observedResult, '`ℹ pass 0`, `ℹ fail 1`, `exit=1`');
  assert.deepEqual(result.evidence.gaps, []);
  assert.equal(result.evidence.runner, 'parent');
  assert.equal(logCheck(root, '.artifacts/r1/runner-evidence.json').code, 0);
  assert.match(result.read('runner-log-check.log'), /^records 2 .* violations 0$/mu);
  assert.match(result.read('runner-log-check.log'), /^exit=0$/mu);
});

test('a step that fails without being RED stays in the evidence and makes the run fail (R8b-1)', async (t) => {
  const root = fixture(t);
  const result = await run(root, [red({ purpose: undefined, expectedExit: undefined }), good()]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.problems, ['unexpected-exit red']);
  assert.deepEqual(
    result.evidence.records.map(({ exit }) => exit),
    [1, 0],
  );
  assert.equal(logCheck(root, '.artifacts/r1/runner-evidence.json').code, 0);
  const passing = await run(root, [red({ command: good().command })], { out: '.artifacts/r2' });
  assert.equal(passing.code, 1);
  assert.deepEqual(passing.problems, ['unexpected-exit red']);
});

test('a result pattern no log line matches fails the run and writes no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  const result = await run(root, [good({ result: [...COUNTS, 'Tests \\d+'] }), print('two', 'a')]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.problems, ['result-missing good']);
  assert.equal(result.evidence, null);
  // The other steps still ran, so their logs can be taken with `reuse`.
  assert.match(result.read('two.log'), /^exit=0$/mu);
  // A pattern is not matched by the command line it stands in.
  const echoed = await run(root, [print('quiet', '', { result: ['console'] })], {
    out: '.artifacts/r2',
  });
  assert.deepEqual(echoed.problems, ['result-missing quiet']);
});

test('a fragment is the last match of the log, without a backtick (R8b-1)', async (t) => {
  const root = fixture(t);
  const step = print('last', 'count=1 a\ncount=2 b\nend', { result: ['count=\\d+'] });
  const result = await run(root, [step]);
  assert.equal(result.evidence.records[0].observedResult, '`count=2`, `exit=0`');
  const tick = await run(root, [print('tick', 'a `b` c', { result: ['a .* c'] })], {
    out: '.artifacts/r2',
  });
  assert.deepEqual(tick.problems, ['result-missing tick']);
});

const GAPS = [{ check: 'scripts/late.test.mjs', reason: 'past the limit', receiver: 'ci' }];
test('a run plan step copies the plan gaps and leaves the closed list out of its outputs (R8b-1, #1153)', async (t) => {
  const root = fixture(t);
  const own = { check: 'pnpm check', reason: 'the CI runs it', receiver: 'post-run' };
  const plan = { schema: PLAN_SCHEMA, gaps: GAPS, local: [{ test: 'good.test.mjs', seconds: 1 }] };
  const local = { id: 'local', command: NODE_TEST, testsFrom: 'plan', label: 'plan local list' };
  const result = await run(root, [planStep(plan), good(local)], {
    spec: { gaps: [own, GAPS[0]] },
  });
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  assert.deepEqual(result.evidence.gaps, [own, ...GAPS]);
  assert.ok(existsSync(join(root, '.artifacts/r1/run-plan.closed.txt')));
  assert.deepEqual(result.evidence.records[0].outputPaths, [
    '.artifacts/r1/plan.log',
    '.artifacts/r1/run-plan.json',
  ]);
  assert.equal(
    result.evidence.records[1].command,
    'node --test --test-reporter=spec good.test.mjs',
  );
  assert.equal(logCheck(root, '.artifacts/r1/runner-evidence.json').code, 0);
  // With the closed list among the outputs the same evidence is refused: the list has no header line.
  const listed = structuredClone(result.evidence);
  listed.records[0].outputPaths.push('.artifacts/r1/run-plan.closed.txt');
  writeFileSync(join(root, '.artifacts/listed.json'), JSON.stringify(listed));
  const refused = logCheck(root, '.artifacts/listed.json');
  assert.equal(refused.code, 1);
  assert.match(refused.out, /header-mismatch/u);
});

test('an empty local list skips its step and an unreadable run plan writes no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  const local = good({ id: 'local', command: NODE_TEST, testsFrom: 'plan' });
  const empty = await run(root, [planStep({ schema: PLAN_SCHEMA, gaps: [], local: [] }), local]);
  assert.equal(empty.code, 0, empty.stdout);
  assert.equal(empty.evidence.records.length, 1);
  assert.equal(empty.read('local.log'), null);
  assert.match(empty.stdout, /^step local skipped: /mu);
  for (const [index, value] of [
    { schema: 'other/v1', gaps: [], local: [] },
    { schema: PLAN_SCHEMA, gaps: [] },
    { schema: PLAN_SCHEMA, gaps: [{ check: 'x', reason: '', receiver: 'ci' }], local: [] },
  ].entries()) {
    const out = `.artifacts/bad${index}`;
    const bad = await run(root, [planStep(value), local], { out });
    assert.equal(bad.code, 1, bad.stdout);
    assert.deepEqual(bad.problems, ['run-plan-unreadable plan', 'run-plan-unreadable local']);
    assert.equal(bad.evidence, null);
  }
  // A file that holds no JSON, and one the command did not write.
  for (const [name, command, missing] of [
    ['text', ['node', 'plan.mjs', '{out}/run-plan.json', 'no json'], []],
    ['none', ['node', '-e', "console.log('plan written')"], ['output-missing plan']],
  ]) {
    const step = { ...planStep({}), command };
    const bad = await run(root, [step, local], { out: `.artifacts/${name}` });
    assert.equal(bad.code, 1, bad.stdout);
    assert.deepEqual(bad.problems, [
      'run-plan-unreadable plan',
      ...missing,
      'run-plan-unreadable local',
    ]);
    assert.match(
      bad.stdout,
      new RegExp(`^problem run-plan-unreadable plan: \\.artifacts/${name}/run-plan\\.json: `, 'mu'),
    );
    assert.equal(bad.evidence, null);
  }
});

test('a step past its time limit is stopped with its children and recorded with exit 124 (R8b-1)', async (t) => {
  const root = fixture(t);
  const child = "setInterval(() => {}, 1000); console.log('child ' + process.pid)";
  const parent = `require('node:child_process').spawn('node', ['-e', ${JSON.stringify(child)}], { stdio: 'inherit' }); setInterval(() => {}, 1000)`;
  const step = {
    id: 'slow',
    command: ['node', '-e', parent],
    timeoutSeconds: 5,
    result: ['child \\d+'],
  };
  const result = await run(root, [step, print('next', 'a')]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.problems, ['timed-out slow']);
  assert.equal(result.evidence.records[0].exit, 124);
  assert.match(result.read('slow.log'), /^review-runner: stopped at the time limit of 5s$/mu);
  const pid = Number(/^child (\d+)$/mu.exec(result.read('slow.log'))[1]);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  assert.match(result.read('next.log'), /^exit=0$/mu);
});

test('a command that cannot start is recorded with exit 127 (R8b-1)', async (t) => {
  const root = fixture(t);
  const result = await run(root, [
    { id: 'none', command: ['no-such-command-r8b'], timeoutSeconds: 5, result: [] },
  ]);
  assert.equal(result.code, 1);
  assert.equal(result.evidence.records[0].exit, 127);
  assert.match(result.read('none.log'), /^review-runner: .*ENOENT/mu);
});

test('a stopOnFailure step that fails ends the run without evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  const failing = { ...red({ purpose: undefined, expectedExit: undefined }), stopOnFailure: true };
  const result = await run(root, [failing, print('next', 'a')]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.problems, ['unexpected-exit red', 'stopped red']);
  assert.equal(result.read('next.log'), null);
  assert.equal(result.evidence, null);
  const passing = await run(root, [good({ stopOnFailure: true }), print('next', 'a')], {
    out: '.artifacts/r2',
  });
  assert.equal(passing.code, 0, passing.stdout);
  assert.equal(passing.evidence.records.length, 2);
});

test('a traced step has the trace beside its log and a coverage step names its directory (R8b-1)', async (t) => {
  const root = fixture(t);
  const command = [
    'node',
    '-e',
    "require('node:fs').readFileSync('plan.mjs'); console.log('read=1')",
  ];
  const result = await run(root, [
    { id: 'traced', command, timeoutSeconds: 60, result: ['read=\\d'], trace: true },
    good({ coverageDir: '{out}/coverage' }),
  ]);
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  const [traced, covered] = result.evidence.records;
  assert.deepEqual(traced.outputPaths, [
    '.artifacts/r1/traced.log',
    '.artifacts/r1/traced.trace.json',
  ]);
  const trace = JSON.parse(result.read('traced.trace.json'));
  // review-run matches a trace with its record by the command text.
  assert.equal(trace.argv.join(' '), traced.command);
  assert.ok(trace.reads.some(({ path }) => path === 'plan.mjs'));
  assert.equal(covered.coverageDir, '.artifacts/r1/coverage');
  assert.ok(readdirSync(join(root, covered.coverageDir)).length > 0);
  assert.equal(traced.coverageDir, undefined);
});

test('a traced step past its limit still ends its log with an exit line (R8b-1)', async (t) => {
  const root = fixture(t);
  // The last line the command printed reads like the end of a log.
  const print = "console.log('up=1\\nexit=124'); setInterval(() => {}, 1000)";
  const command = ['node', '-e', print];
  const step = { id: 'slow', command, timeoutSeconds: 5, result: ['up=1'], trace: true };
  const result = await run(root, [step]);
  assert.deepEqual(result.problems, ['timed-out slow']);
  assert.deepEqual(result.evidence.records[0].outputPaths, ['.artifacts/r1/slow.log']);
  assert.match(
    result.read('slow.log'),
    /\nreview-runner: stopped at the time limit of 5s\nseconds=\d+\nexit=124\n$/u,
  );
});

test('listed outputs join the record and a missing one writes no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  const write = "require('node:fs').writeFileSync(process.argv[1], '{}')";
  const outputs = ['{out}/made.json'];
  const step = { id: 'one', command: ['node', '-e', write, ...outputs], timeoutSeconds: 60 };
  const result = await run(root, [{ ...step, result: [], outputs }]);
  const paths = ['.artifacts/r1/one.log', '.artifacts/r1/made.json'];
  assert.deepEqual(result.evidence.records[0].outputPaths, paths);
  const missing = await run(root, [print('one', 'a', { outputs: ['{out}/absent.json'] })], {
    out: '.artifacts/r2',
  });
  assert.equal(missing.code, 1);
  assert.deepEqual(missing.problems, ['output-missing one']);
  assert.equal(missing.evidence, null);
});

test('a step runs in its cwd and the header in a command is shown by name (R8b-1)', async (t) => {
  const root = fixture(t);
  mkdirSync(join(root, 'sub'));
  const command = [
    'node',
    '-p',
    "'in=' + process.cwd().split('/').at(-1) + ' ' + process.argv[1]",
    '{header}',
  ];
  const step = { id: 'sub', command, cwd: 'sub', timeoutSeconds: 60, result: ['in=\\w+'] };
  const result = await run(root, [step]);
  assert.equal(result.evidence.records[0].observedResult, '`in=sub`, `exit=0`');
  assert.match(result.evidence.records[0].command, /^\(cd sub\) node -p .* <logHeader>$/u);
  assert.ok(result.read('sub.log').includes(`in=sub ${HEADER}`));
});

test('a base step records the base and merge-base commits at the start and the end (R8b-1)', async (t) => {
  const root = fixture(t);
  const before = git(root, 'rev-parse', 'HEAD');
  git(root, 'branch', 'base');
  const base = { id: 'base', base: 'base' };
  const still = await run(root, [base, good()]);
  assert.equal(still.code, 0, `${still.stdout}${still.stderr}`);
  assert.equal(
    still.evidence.records[0].observedResult,
    `\`base=${before}\`, \`merge-base=${before}\`, \`base-moved=no\`, \`merge-base-moved=no\`, \`head-moved=no\`, \`exit=0\``,
  );
  // Another session moves the base branch while the steps run.
  const next = git(root, 'commit-tree', '-p', before, '-m', 'next', 'HEAD^{tree}');
  const move = { ...print('move', ''), command: ['git', 'update-ref', 'refs/heads/base', next] };
  const moved = await run(root, [base, move], { out: '.artifacts/r2' });
  assert.equal(moved.code, 0, moved.stdout);
  const lines = moved.read('base.log').split('\n');
  assert.match(
    lines[3],
    new RegExp(`^start \\S+ head=${before} base=${before} merge-base=${before}$`, 'u'),
  );
  assert.match(
    lines[4],
    new RegExp(`^end \\S+ head=${before} base=${next} merge-base=${before}$`, 'u'),
  );
  assert.match(
    moved.evidence.records[0].observedResult,
    /`base-moved=yes`, `merge-base-moved=no`/u,
  );
  // A HEAD that moves means the steps did not run on one snapshot.
  const commit = ['git', '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit'];
  const head = { ...print('head', ''), command: [...commit, '-q', '--allow-empty', '-m', 'x'] };
  const changed = await run(root, [base, head], { out: '.artifacts/r3' });
  assert.equal(changed.code, 1);
  assert.deepEqual(changed.problems, ['head-changed base']);
  assert.equal(changed.evidence, null);
});

test('a base that is gone when the steps end writes no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  git(root, 'branch', 'base');
  const remove = {
    ...print('remove', ''),
    command: ['git', 'update-ref', '-d', 'refs/heads/base'],
  };
  const gone = await run(root, [{ id: 'base', base: 'base' }, remove]);
  assert.equal(gone.code, 1, gone.stdout);
  assert.deepEqual(gone.problems, ['base-unreadable base']);
  assert.equal(gone.evidence, null);
});

// A run refuses to take the step from an earlier output directory, and so writes no evidence.
async function refusesReuse(root, out, step, options = {}) {
  const refused = await run(root, [step, print('own', 'own')], { out, ...options });
  assert.deepEqual(refused.problems, [`reuse-refused ${step.id}`], `${out}: ${refused.stdout}`);
  assert.equal(refused.code, 1);
  assert.equal(refused.evidence, null);
}

test('reuse takes a finished step of the same header and command and refuses any other (R8b-1)', async (t) => {
  const root = fixture(t);
  const words = { command: ['node', '-p', 'process.argv.length', 'a b'], timeoutSeconds: 60 };
  const count = { id: 'count', ...words, result: ['\\d+'] };
  const note = print('note', 'a', { trace: true });
  const first = await run(root, [good({ result: ['absent'] }), note, count]);
  assert.equal(first.evidence, null);
  const before = first.read('good.log');
  const reuse = '.artifacts/r1';
  const second = await run(root, [good({ reuse }), { ...note, reuse }], {
    out: '.artifacts/r2',
  });
  assert.equal(second.code, 0, `${second.stdout}${second.stderr}`);
  assert.deepEqual(second.evidence.records[0].outputPaths, ['.artifacts/r1/good.log']);
  assert.equal(second.read('good.log'), null);
  assert.equal(first.read('good.log'), before);
  await refusesReuse(
    root,
    '.artifacts/r3',
    good({ reuse, command: [...good().command, 'bad.test.mjs'] }),
  );
  await refusesReuse(root, '.artifacts/r4', good({ reuse, id: 'other' }));
  await refusesReuse(root, '.artifacts/r5', good({ reuse }), { header: OTHER_HEADER });
  // A node of another version, which the environment of this run would not name.
  mkdirSync(join(root, '.artifacts/bin'));
  const node = `#!/bin/sh\n[ "$1" = --version ] && exec echo v1.2.3\nexec '${process.execPath}' "$@"\n`;
  writeFileSync(join(root, '.artifacts/bin/node'), node, { mode: 0o755 });
  const env = { ...ENV, PATH: `${join(root, '.artifacts/bin')}:${ENV.PATH}` };
  await refusesReuse(root, '.artifacts/r11', good({ reuse }), { env });
  // Another argv with the same text, and coverage the step did not collect.
  const apart = [...words.command.slice(0, -1), 'a', 'b'];
  await refusesReuse(root, '.artifacts/r6', { ...count, command: apart, reuse });
  await refusesReuse(root, '.artifacts/r7', good({ reuse, coverageDir: '{out}/coverage' }));
  // A log or a trace that is not what the step left, and a finish record cut short.
  writeFileSync(join(root, '.artifacts/r1/good.log'), before.replace('pass 1', 'pass 2'));
  await refusesReuse(root, '.artifacts/r8', good({ reuse }));
  rmSync(join(root, '.artifacts/r1/note.trace.json'));
  await refusesReuse(root, '.artifacts/r9', { ...note, reuse });
  writeFileSync(join(root, '.artifacts/r1/count.step.json'), '{"schema": "review-runner-st');
  await refusesReuse(root, '.artifacts/r10', { ...count, reuse });
});

test('reuse takes the files a step left when it ended and no other (R8b-1)', async (t) => {
  const root = fixture(t);
  const made = { outputs: ['{out}/made.json'] };
  const steps = [
    print('typo', 'a', made),
    print('plain', 'b'),
    good({ coverageDir: '{out}/coverage' }),
    planStep({ schema: PLAN_SCHEMA, local: [], gaps: [] }),
  ];
  const first = await run(root, steps);
  assert.deepEqual(first.problems, ['output-missing typo']);
  const at = (path) => join(root, '.artifacts/r1', path);
  const reuse = '.artifacts/r1';
  const [typo, plain, covered, plan] = steps.map((step) => ({ ...step, reuse }));
  const whole = await run(root, [plain, covered, plan], { out: '.artifacts/r2' });
  assert.equal(whole.code, 0, `${whole.stdout}${whole.stderr}`);
  // An output that was missing when the step ended, made by hand later, and one named only now.
  writeFileSync(at('made.json'), '{}');
  await refusesReuse(root, '.artifacts/r3', typo);
  await refusesReuse(root, '.artifacts/r4', { ...plain, ...made });
  await refusesReuse(root, '.artifacts/r5', { ...plain, runPlan: '{out}/run-plan.json' });
  // A run plan and a coverage directory that are not what the step left.
  writeFileSync(at('run-plan.json'), first.read('run-plan.json').replace('[]', '[ ]'));
  await refusesReuse(root, '.artifacts/r6', plan);
  rmSync(at(`coverage/${readdirSync(at('coverage'))[0]}`));
  await refusesReuse(root, '.artifacts/r7', covered);
});

test('a carried record keeps the round that made its log and is left to the registration (R8b-1)', async (t) => {
  const root = fixture(t);
  await run(root, [good({ label: 'suite' }), print('note', 'a')]);
  const record = 'node --test --test-reporter=spec good.test.mjs (suite)';
  const evidence = '.artifacts/r1/runner-evidence.json';
  const carry = { id: 'carried', carry: { evidence, record, reviewId: '48312215-a69789d4' } };
  const header = OTHER_HEADER;
  const result = await run(root, [print('own', 'a'), carry], { out: '.artifacts/r2', header });
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  const carried = result.evidence.records[1];
  assert.equal(carried.carriedFrom, '48312215-a69789d4');
  assert.equal(carried.sourceDigest, OTHER_DIGEST);
  assert.deepEqual(carried.outputPaths, ['.artifacts/r1/good.log']);
  assert.match(result.read('runner-log-check.log'), /^records 1 /mu);
  // A record that round carried itself keeps its first round.
  const again = { id: 'again', carry: { ...carry.carry, reviewId: '11111111-22222222' } };
  again.carry.evidence = '.artifacts/r2/runner-evidence.json';
  const third = await run(root, [print('own', 'a'), again], { out: '.artifacts/r3', header });
  assert.equal(third.evidence.records[1].carriedFrom, '48312215-a69789d4');
});

// OSS-RL P12 R12-2: a gaps row that names the CI plan targets of its check. The runner writes the CI target list itself
// (evidence-selector ci-targets) from the ref of the spec's base step. The fixture has a CI plan module of its own.
const CI_ROW = {
  check: 'web unit',
  reason: 'the CI runs it',
  receiver: 'ci',
  targets: ['web:ci:test'],
};
const CI_TARGETS = ['web:ci:check', 'web:ci:test'];
const BASE_STEP = { id: 'base', base: 'base' };
function ciFixture(t, answer = {}) {
  const root = fixture(t);
  git(root, 'branch', 'base');
  const plan = { rows: [{ tasks: CI_TARGETS }], failOpen: null, uncovered: [], ...answer };
  mkdirSync(join(root, 'scripts/ci/lanes'), { recursive: true });
  writeFileSync(
    join(root, 'scripts/ci/lanes/ci-plan.mjs'),
    `export const planComparison = () => (${JSON.stringify(plan)});\n`,
  );
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'plan');
  return root;
}

test('a spec with targets gets the CI target list of its base ref (OSS-RL P12 R12-2)', async (t) => {
  const root = ciFixture(t);
  const other = { ...CI_ROW, targets: ['web:ci:check'] };
  const gaps = [CI_ROW, other, CI_ROW, { ...CI_ROW, check: 'image', receiver: 'post-merge' }];
  delete gaps[3].targets;
  const result = await run(root, [BASE_STEP, print('own', 'a')], { spec: { gaps } });
  assert.equal(result.code, 0, `R12-2: ${result.stdout}${result.stderr}`);
  // Two rows that differ in their targets only are two rows.
  assert.deepEqual(result.evidence.gaps, [CI_ROW, other, gaps[3]]);
  const list = JSON.parse(result.read('ci-targets.json'));
  assert.equal(list.schema, 'evidence-selector-ci-targets/v1');
  assert.deepEqual(list.targets, CI_TARGETS);
  assert.equal(list.base, git(root, 'rev-parse', 'base'));
  assert.equal(list.head, git(root, 'rev-parse', 'HEAD'));
  const record = result.evidence.records.find(({ outputPaths }) =>
    outputPaths.includes('.artifacts/r1/ci-targets.json'),
  );
  assert.equal(
    record.command,
    'node scripts/agents/common/evidence-selector.mjs ci-targets --base base --out .artifacts/r1/ci-targets.json',
  );
  assert.equal(record.exit, 0);
  assert.equal(result.evidence.records.length, 3);
  assert.equal(logCheck(root, '.artifacts/r1/runner-evidence.json').code, 0);
  // The same ref in two base steps is one base.
  const twice = await run(
    root,
    [BASE_STEP, { ...BASE_STEP, id: 'later', label: 'later' }, good()],
    {
      out: '.artifacts/r2',
      spec: { gaps: [CI_ROW] },
    },
  );
  assert.equal(twice.code, 0, `R12-2: ${twice.stdout}${twice.stderr}`);
  // A name the CI plan does not have.
  const wrong = await run(root, [BASE_STEP, good()], {
    out: '.artifacts/r3',
    spec: { gaps: [{ ...CI_ROW, targets: ['web:ci:e2e'] }] },
  });
  assert.equal(wrong.code, 1);
  assert.deepEqual(wrong.problems, ['ci-target-unknown ci-targets']);
  assert.equal(wrong.read('good.log'), null, 'R17-6: no other step ran');
  assert.equal(wrong.evidence, null);
  assert.match(
    wrong.stdout,
    /^gaps\[0\]\tci-target-unknown\t.*web:ci:check/mu,
    'R12-2: the names to choose from are on the screen',
  );
});

test('a CI target that is not in the list ends the run before the other steps, also for a check of the run plan (OSS-RL P17 R17-6)', async (t) => {
  const root = ciFixture(t);
  const handed = { check: CI_ROW.check, reason: 'the plan hands it to the CI', receiver: 'ci' };
  const plan = planStep({ schema: PLAN_SCHEMA, gaps: [handed], local: [] });
  const steps = [BASE_STEP, plan, good()];
  const next = (out, gaps) => run(root, steps, { out, spec: { gaps } });
  const image = { check: 'image', reason: 'after the merge', receiver: 'post-merge' };
  // The end check leaves a row about a check of the run plan to the plan, so this name went through.
  const planned = await next('.artifacts/r0', [{ ...CI_ROW, targets: ['web:ci:e2e'] }]);
  assert.equal(planned.code, 1, `R17-6: a check of the run plan: ${planned.stdout}`);
  assert.deepEqual(planned.problems, ['ci-target-unknown ci-targets']);
  assert.match(
    planned.stdout,
    /^gaps\[0\]\tci-target-unknown\t.*it runs web:ci:check, web:ci:test;/mu,
  );
  assert.equal(planned.read('good.log'), null);
  // The second and the fourth row are wrong, each with a name of its own.
  const wrong = await next('.artifacts/r1', [
    image,
    { ...CI_ROW, targets: ['web:ci:test', 'web:ci:e2e'] },
    CI_ROW,
    { ...CI_ROW, check: 'api unit', targets: ['api:ci:unit'] },
  ]);
  assert.equal(wrong.code, 1, `R17-6: ${wrong.stdout}${wrong.stderr}`);
  assert.deepEqual(wrong.problems, ['ci-target-unknown ci-targets'], 'R17-6');
  assert.deepEqual(
    [...wrong.stdout.matchAll(/^gaps\[(\d+)\]\tci-target-unknown\t.*does not run ([^;]+);/gmu)].map(
      ([, gap, names]) => [gap, names],
    ),
    [
      ['1', 'web:ci:e2e'],
      ['3', 'api:ci:unit'],
    ],
  );
  for (const log of ['run-plan.log', 'plan.log', 'good.log', 'runner-log-check.log'])
    assert.equal(wrong.read(log), null, `R17-6: ${log}`);
  assert.equal(wrong.evidence, null);
  // The right name, and the row of the run plan as it is.
  const right = await next('.artifacts/r2', [CI_ROW, image]);
  assert.equal(right.code, 0, `R17-6: ${right.stdout}${right.stderr}`);
  assert.deepEqual(right.evidence.gaps, [CI_ROW, image, handed]);
  assert.ok(right.read('good.log'));
  // A copy of that row has no targets, and beside a row with targets it passes as before.
  const copied = await next('.artifacts/r3', [handed, { ...CI_ROW, check: 'web e2e' }]);
  assert.equal(copied.code, 0, `R17-6: ${copied.stdout}${copied.stderr}`);
  assert.deepEqual(copied.problems, []);
});

test('a spec with targets and no single base ref, or a ci-targets step of its own, is an input error (OSS-RL P12 R12-2)', async (t) => {
  const root = ciFixture(t);
  git(root, 'branch', 'other');
  const own = print('own', 'a');
  for (const [name, steps, says] of [
    ['no base step', [own], /targets.*base step/u],
    [
      'two refs',
      [BASE_STEP, { id: 'other', base: 'other' }, own],
      /targets.*base step.*base, other/u,
    ],
    ['the id of the added step', [BASE_STEP, print('ci-targets', 'a')], /ci-targets/u],
  ]) {
    const result = await start(root, { steps, gaps: [CI_ROW] }).ended;
    assert.equal(result.code, 2, `R12-2: ${name}: ${result.stdout}`);
    assert.match(result.stderr, says, `R12-2: ${name}`);
    assert.ok(!existsSync(join(root, '.artifacts/r1')), `R12-2: ${name}: no step ran`);
  }
  const empty = await start(root, {
    steps: [BASE_STEP, own],
    gaps: [{ ...CI_ROW, targets: [] }],
  }).ended;
  assert.equal(empty.code, 2);
  assert.match(empty.stderr, /gaps\[0\]\.targets/u, 'R12-2: an empty list');
  // Without targets in a row neither a base step nor the list is needed.
  const none = await run(root, [print('ci-targets', 'a')], {
    spec: { gaps: [{ check: 'image', reason: 'after the merge', receiver: 'post-merge' }] },
  });
  assert.equal(none.code, 0, none.stderr);
  assert.equal(none.read('ci-targets.json'), null);
});

test('a step of the spec with the id ci-targets is no list to compare names with (OSS-RL P17 R17-6)', async (t) => {
  const root = fixture(t);
  const row = { check: 'web unit', reason: 'the CI runs it', receiver: 'post-merge' };
  for (const [index, gaps] of [undefined, [], [row]].entries()) {
    const result = await run(root, [print('ci-targets', 'a'), print('own', 'b')], {
      spec: { gaps },
      out: `.artifacts/own-${index}`,
    });
    const says = `R17-6: gaps ${JSON.stringify(gaps)}: ${result.stdout}${result.stderr}`;
    assert.equal(result.code, 0, says);
    assert.deepEqual(result.problems, [], says);
    assert.equal(result.evidence.records.length, 2, says);
  }
});

test('a CI plan Nx did not answer ends the run before the other steps (OSS-RL P12 R12-2)', async (t) => {
  const root = ciFixture(t, { failOpen: 'nx-failed: spawnSync nx ENOENT' });
  const result = await run(root, [BASE_STEP, print('own', 'a')], { spec: { gaps: [CI_ROW] } });
  assert.equal(result.code, 1, `R12-2: ${result.stdout}${result.stderr}`);
  assert.deepEqual(result.problems, [
    'unexpected-exit ci-targets',
    'output-missing ci-targets',
    'stopped ci-targets',
  ]);
  assert.match(result.read('ci-targets.log'), /nx-failed: spawnSync nx ENOENT/u);
  assert.equal(result.read('own.log'), null);
  assert.equal(result.evidence, null);
});

test('a ci row of a carried run plan passes, and one the plan does not have needs targets (OSS-RL P12 R12-2)', async (t) => {
  const root = fixture(t);
  const plan = { schema: PLAN_SCHEMA, gaps: GAPS, local: [] };
  const first = await run(root, [planStep(plan)]);
  assert.equal(first.code, 0, first.stdout);
  const carry = {
    evidence: '.artifacts/r1/runner-evidence.json',
    record: first.evidence.records[0].command,
    reviewId: '48312215-a69789d4',
  };
  const steps = [print('own', 'a'), { id: 'carried', carry }];
  const next = (out, gaps, own = steps) =>
    run(root, own, { out, header: OTHER_HEADER, spec: { gaps } });
  const same = await next('.artifacts/r2', GAPS);
  assert.equal(same.code, 0, `R12-2: ${same.read('runner-log-check.log')}`);
  assert.deepEqual(same.evidence.gaps, GAPS);
  // This round's own run plan with the same row is still compared.
  const both = await next('.artifacts/r3', [], [planStep(plan), ...steps]);
  assert.equal(both.code, 0, `R12-2: ${both.read('runner-log-check.log')}`);
  assert.deepEqual(both.evidence.gaps, GAPS);
  const other = await next('.artifacts/r4', [...GAPS, { ...GAPS[0], check: 'pnpm check' }]);
  assert.equal(other.code, 1, 'R12-2: a ci row the carried plan does not have');
  assert.match(other.read('runner-log-check.log'), /\tci-targets-missing\t\tpnpm check: /u);
});

const lockOf = (root, fields = {}) => ({
  directory: join(root, '.artifacts/lock'),
  owner: 'session r1',
  waitSeconds: 20,
  pollSeconds: 0.1,
  ...fields,
});
test('a lock step holds the lock while it runs and gives back only its own (R8b-1)', async (t) => {
  const root = fixture(t);
  const command = [
    'node',
    '-p',
    "require('node:fs').readFileSync('.artifacts/lock/owner', 'utf8')",
  ];
  const step = {
    id: 'held',
    command,
    timeoutSeconds: 60,
    result: ['session r1 \\S+ held'],
    lock: true,
  };
  const free = print('free', '', {
    command: ['node', '-p', "'lock=' + require('node:fs').existsSync('.artifacts/lock')"],
    result: ['lock=\\w+'],
  });
  const result = await run(root, [step, free], { spec: { lock: lockOf(root) } });
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.evidence.records[1].observedResult, /lock=false/u);
  // Another run took the place meanwhile: its lock stays.
  const taken = print('taken', '', {
    command: ['node', '-e', "require('node:fs').writeFileSync('.artifacts/lock/owner', 'other')"],
    lock: true,
  });
  const other = await run(root, [taken], { out: '.artifacts/r2', spec: { lock: lockOf(root) } });
  assert.equal(other.code, 0, other.stdout);
  assert.match(other.stdout, /^lock taken: the owner is another run; left in place$/mu);
  assert.equal(readFileSync(join(root, '.artifacts/lock/owner'), 'utf8'), 'other');
  // And a lock that stays held past the wait is a problem.
  const late = await run(root, [step], {
    out: '.artifacts/r3',
    spec: { lock: lockOf(root, { waitSeconds: 0.3 }) },
  });
  assert.equal(late.code, 1);
  assert.deepEqual(late.problems, ['lock-timeout held']);
  assert.equal(late.evidence, null);
  assert.equal(readFileSync(join(root, '.artifacts/lock/owner'), 'utf8'), 'other');
});

// Ready from the second call on.
const SECOND_CALL = [
  'node',
  '-e',
  "const fs = require('node:fs'); const seen = fs.existsSync('.artifacts/seen'); fs.writeFileSync('.artifacts/seen', ''); process.exit(seen ? 0 : 1)",
];
test('a lock whose ready command fails is given back and taken again (R8b-1)', async (t) => {
  const root = fixture(t);
  const result = await run(root, [print('one', 'a', { lock: true })], {
    spec: { lock: lockOf(root, { ready: SECOND_CALL }) },
  });
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  assert.ok(existsSync(join(root, '.artifacts/seen')));
  assert.ok(!existsSync(join(root, '.artifacts/lock')));
  const never = await run(root, [print('one', 'a', { lock: true })], {
    out: '.artifacts/r2',
    spec: { lock: lockOf(root, { ready: ['node', '-e', 'process.exit(1)'], waitSeconds: 0.5 }) },
  });
  assert.deepEqual(never.problems, ['lock-timeout one']);
  assert.ok(!existsSync(join(root, '.artifacts/lock')));
});

test('a signal stops the running step, gives the lock back and writes no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  const step = print('slow', '', {
    command: ['node', '-e', "console.log('up'); setInterval(() => {}, 1000)"],
    lock: true,
  });
  const { child, ended } = start(root, { steps: [step, print('next', 'a')], lock: lockOf(root) });
  const log = join(root, '.artifacts/r1/slow.log');
  while (!existsSync(log) || !readFileSync(log, 'utf8').includes('\nup\n'))
    await new Promise((done) => setTimeout(done, 50));
  child.kill('SIGTERM');
  const result = await ended;
  assert.equal(result.code, 130, `${result.stdout}${result.stderr}`);
  assert.equal(result.evidence, null);
  assert.equal(result.read('next.log'), null);
  assert.match(result.read('slow.log'), /\nreview-runner: stopped by a signal\nseconds=/u);
  assert.ok(!existsSync(join(root, '.artifacts/lock')));
});

const until = async (condition) => {
  const end = Date.now() + 30_000;
  while (!condition()) {
    assert.ok(Date.now() < end, 'the run never came to the awaited point');
    await new Promise((done) => setTimeout(done, 5));
  }
};
// A process that ended keeps its number until its parent takes its exit (state `Z`), and a signal still reaches it.
const running = (pid) => {
  const { error, stdout } = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], {
    encoding: 'utf8',
  });
  assert.ifError(error);
  const state = stdout.trim();
  return state !== '' && !state.startsWith('Z');
};
// OSS-RL P13 R13-6: under load a process can end and wait a while for its parent to take its exit; it runs no more.
test('a process that ended and was not taken by its parent does not count as running (OSS-RL P13 R13-6)', async (t) => {
  // The shell starts a child and turns into a program that never takes its exit. The child reads until the test closes its
  // input, so that it does not end before: a shell would take its exit.
  const parent = spawn('sh', ['-c', 'exec 3<&0; cat <&3 & echo $!; exec sleep 60 3<&-'], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  t.after(() => parent.kill('SIGKILL'));
  const pid = Number(String((await once(parent.stdout, 'data'))[0]));
  const ps = (field, of) =>
    spawnSync('ps', ['-o', `${field}=`, '-p', String(of)], { encoding: 'utf8' }).stdout.trim();
  await until(() => /(?:^|\/)sleep$/u.test(ps('comm', parent.pid)));
  assert.equal(running(pid), true, 'R13-6: a child that waits');
  parent.stdin.end();
  await until(() => ps('stat', pid).startsWith('Z'));
  assert.equal(running(pid), false, 'R13-6: ended, not taken');
  assert.equal(running(parent.pid), true, 'R13-6: a process that runs');
});
const stopped = (result) => {
  assert.equal(result.code, 130, `${result.stdout}${result.stderr}`);
  assert.deepEqual(result.problems, []);
  assert.equal(result.evidence, null);
};

test('a signal while a step waits for the lock starts no step and takes no lock (R8b-1)', async (t) => {
  const steps = [print('held', 'a', { lock: true }), print('next', 'b')];
  const stop = async (root, fields, waiting) => {
    const { child, ended } = start(root, {
      steps,
      lock: lockOf(root, { pollSeconds: 15, ...fields }),
    });
    await until(waiting);
    child.kill('SIGTERM');
    const result = await ended;
    stopped(result);
    assert.equal(result.read('held.log'), null, 'the step that waited');
    assert.equal(result.read('next.log'), null, 'the step after it');
  };
  // Another session holds the lock and keeps it.
  const root = fixture(t);
  const lock = join(root, '.artifacts/lock');
  mkdirSync(lock);
  await stop(root, {}, () => existsSync(join(root, '.artifacts/r1')));
  assert.ok(existsSync(lock));
  // The lock is free while the run waits: the run gave it back itself, its first ready command having failed.
  const free = fixture(t);
  const given = join(free, '.artifacts/lock');
  await stop(
    free,
    { ready: SECOND_CALL },
    () => existsSync(join(free, '.artifacts/seen')) && !existsSync(given),
  );
  assert.ok(!existsSync(given));
});

test('a signal while the ready command runs gives the lock back and starts no step (R8b-1)', async (t) => {
  const root = fixture(t);
  // It ends with exit 0 only after the signal.
  const ready = [
    'node',
    '-e',
    "process.on('SIGTERM', () => setTimeout(() => process.exit(0), 100)); setInterval(() => {}, 1000); require('node:fs').writeFileSync('.artifacts/ready', '')",
  ];
  const { child, ended } = start(root, {
    steps: [print('held', 'a', { lock: true })],
    lock: lockOf(root, { ready }),
  });
  await until(() => existsSync(join(root, '.artifacts/ready')));
  child.kill('SIGTERM');
  const result = await ended;
  stopped(result);
  assert.equal(result.read('held.log'), null, 'the step whose lock was being checked');
  assert.ok(!existsSync(join(root, '.artifacts/lock')));
});

test('a stopped step gives the lock back once every process it started has ended (R8b-1)', async (t) => {
  const root = fixture(t);
  // The child ignores SIGTERM and outlives the command, which ends on it.
  const deaf = `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync('.artifacts/pid', String(process.pid)); setInterval(() => {}, 1000)`;
  const parent = `require('node:child_process').spawn('node', ['-e', ${JSON.stringify(deaf)}], { stdio: 'ignore' }); setInterval(() => {}, 1000)`;
  const pidFile = join(root, '.artifacts/pid');
  for (const [out, seconds] of [
    ['.artifacts/r1', 60],
    ['.artifacts/r2', 5],
  ]) {
    rmSync(pidFile, { force: true });
    const step = { id: 'slow', command: ['node', '-e', parent], timeoutSeconds: seconds };
    const { child, ended } = start(
      root,
      { steps: [{ ...step, result: [], lock: true }], lock: lockOf(root) },
      { out },
    );
    await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    t.after(() => running(pid) && process.kill(pid, 'SIGKILL'));
    if (seconds === 60) child.kill('SIGTERM');
    await until(() => !existsSync(join(root, '.artifacts/lock')));
    assert.equal(running(pid), false, `${out}: the child outlived the lock`);
    const result = await ended;
    if (seconds === 60) stopped(result);
    else assert.deepEqual(result.problems, ['timed-out slow']);
  }
});

test('a step that did not end by itself is never taken by reuse (R8b-1)', async (t) => {
  const root = fixture(t);
  const pidFile = join(root, '.artifacts/pid');
  const alive =
    "require('node:fs').writeFileSync('.artifacts/pid', String(process.pid)); setInterval(() => {}, 1000)";
  const cut = async (out, step, stop) => {
    rmSync(pidFile, { force: true });
    const { child, ended } = start(root, { steps: [step] }, { out });
    await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    t.after(() => running(pid) && process.kill(pid, 'SIGKILL'));
    stop(child, pid);
    const result = await ended;
    return result.read(`${step.id}.log`);
  };
  // A RED step that ends with its expected exit because a signal stopped the run.
  const ends = red({
    id: 'signal',
    command: ['node', '-e', `process.on('SIGTERM', () => process.exit(1)); ${alive}`],
    result: [],
  });
  assert.match(await cut('.artifacts/r1', ends, (child) => child.kill('SIGTERM')), /\nexit=1\n$/u);
  await refusesReuse(root, '.artifacts/r2', { ...ends, reuse: '.artifacts/r1' });
  // A runner that was killed ends no log, and the command's own last line reads like the end of one.
  const looks = print('killed', '', { command: ['node', '-e', `console.log('exit=0'); ${alive}`] });
  const kill = (child, pid) => {
    child.kill('SIGKILL');
    process.kill(pid, 'SIGKILL');
  };
  assert.match(await cut('.artifacts/r3', looks, kill), /\nexit=0\n$/u);
  await refusesReuse(root, '.artifacts/r4', { ...looks, reuse: '.artifacts/r3' });
  // The time limit.
  const slow = print('slow', '', { command: ['node', '-e', alive], timeoutSeconds: 5 });
  assert.match(await cut('.artifacts/r5', slow, () => {}), /\nexit=124\n$/u);
  await refusesReuse(root, '.artifacts/r6', { ...slow, reuse: '.artifacts/r5' });
});

test('a step ends when what its command left running has ended too (R8b-1)', async (t) => {
  const root = fixture(t);
  // One ends by itself after the command, the other never does.
  const late = print('late', '', { command: ['sh', '-c', '(sleep 1; echo late=1) & echo done'] });
  const endless = 'echo $$ > .artifacts/pid; while :; do sleep 0.1; done';
  const left = print('left', '', { command: ['sh', '-c', `sh -c '${endless}' & echo done`] });
  const result = await run(
    root,
    [
      { ...late, result: ['late=\\d'] },
      { ...left, lock: true },
    ],
    { spec: { lock: lockOf(root) } },
  );
  assert.equal(result.code, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.read('late.log'), /\ndone\nlate=1\nseconds=\d+\nexit=0\n$/u);
  assert.equal(result.evidence.records[0].observedResult, '`late=1`, `exit=0`');
  assert.match(result.read('left.log'), /\ndone\nseconds=\d+\nexit=0\n$/u);
  const pid = Number(readFileSync(join(root, '.artifacts/pid'), 'utf8'));
  t.after(() => running(pid) && process.kill(pid, 'SIGKILL'));
  assert.equal(running(pid), false, 'it outlived the step');
});

test('a result is a line the command printed, not one the runner wrote (R8b-1)', async (t) => {
  const root = fixture(t);
  const own = await run(root, [
    print('plain', 'a', { result: ['seconds=\\d+'] }),
    print('traced', 'b', { result: ['exit=\\d+'], trace: true }),
    print('version', 'c', { result: ['^v\\d+\\.'], trace: true }),
  ]);
  assert.deepEqual(own.problems, [
    'result-missing plain',
    'result-missing traced',
    'result-missing version',
  ]);
  // A first line that reads like a command line is output all the same.
  const steps = [print('plain', '$ one'), print('traced', '$ two', { trace: true })];
  const printed = await run(
    root,
    steps.map((step) => ({ ...step, result: ['^\\$ \\w+$'] })),
    { out: '.artifacts/r2' },
  );
  assert.equal(printed.code, 0, `${printed.stdout}${printed.stderr}`);
  assert.deepEqual(
    printed.evidence.records.map((record) => record.observedResult),
    ['`$ one`, `exit=0`', '`$ two`, `exit=0`'],
  );
});

test('a signal while runner-log-check runs leaves no evidence (R8b-1)', async (t) => {
  const root = fixture(t);
  await run(root, [good({ label: 'suite' })]);
  const carry = {
    evidence: '.artifacts/r1/runner-evidence.json',
    record: 'node --test --test-reporter=spec good.test.mjs (suite)',
    reviewId: '48312215-a69789d4',
  };
  // A node on PATH that never ends the check.
  mkdirSync(join(root, '.artifacts/bin'));
  const node = [
    '#!/bin/sh',
    'case "$*" in *runner-log-check.mjs*) exec sleep 60 ;; esac',
    `exec '${process.execPath}' "$@"`,
    '',
  ].join('\n');
  writeFileSync(join(root, '.artifacts/bin/node'), node, { mode: 0o755 });
  const { child, ended } = start(
    root,
    { steps: [print('own', 'a'), { id: 'carried', carry }] },
    { out: '.artifacts/r2', env: { ...ENV, PATH: `${join(root, '.artifacts/bin')}:${ENV.PATH}` } },
  );
  await until(() => existsSync(join(root, '.artifacts/r2/runner-log-check.log')));
  child.kill('SIGTERM');
  const result = await ended;
  stopped(result);
  assert.equal(result.read('runner-evidence.own.json'), null);
  assert.match(result.read('own.log'), /^exit=0$/mu);
});

test('a violation runner-log-check finds in the evidence fails the run (R8b-1)', async (t) => {
  const root = fixture(t);
  // The fragment is only digits, which runner-log-check refuses.
  const result = await run(root, [print('bare', '41 done', { result: ['^\\d+'] })]);
  assert.equal(result.code, 1);
  assert.deepEqual(result.problems, ['runner-log-check evidence']);
  assert.match(result.stdout, /invalid-fragment/u);
});

test('a wrong option or spec is an input error before any step runs (exit 2) (R8b-1)', async (t) => {
  const root = fixture(t);
  mkdirSync(join(root, '.artifacts/there'));
  const lock = lockOf(root);
  const bad = [
    [{ steps: [] }],
    [{ steps: [good()], other: 1 }],
    [{ steps: [good()], runner: '한글' }],
    [{ steps: [good()], gaps: [{ check: 'a', reason: '', receiver: 'ci' }] }],
    [{ steps: [good({ timeoutSeconds: undefined })] }],
    [{ steps: [good({ timeoutSeconds: 0 })] }],
    [{ steps: [good({ result: undefined })] }],
    [{ steps: [good({ result: ['('] })] }],
    [{ steps: [good({ result: ['x*'] })] }],
    [{ steps: [good({ command: 'node -v' })] }],
    // A text of more lines would put lines nothing printed between the command line of the log and the output.
    [{ steps: [{ ...good(), command: ['sh', '-c', 'true\n# pass 5'] }] }],
    [{ steps: [good({ label: 'one\ntwo' })] }],
    [{ steps: [good({ id: 'Good' })] }],
    [{ steps: [good({ id: 'runner-log-check' })] }],
    [{ steps: [good(), good({ label: 'again' })] }],
    [{ steps: [good(), good({ id: 'again' })] }],
    [{ steps: [good({ purpose: 'red' })] }],
    [{ steps: [good({ expectedExit: 1 })] }],
    [{ steps: [red({ expectedExit: 0 })] }],
    [{ steps: [good({ extra: 1 })] }],
    [{ steps: [good({ lock: true })] }],
    [{ steps: [good({ lock: true })], lock: { ...lock, directory: 'lock' } }],
    [{ steps: [good({ lock: true })], lock: { ...lock, waitSeconds: undefined } }],
    [{ steps: [good({ lock: true })], lock: { ...lock, directory: join(root, 'none/lock') } }],
    [{ steps: [good({ trace: true, cwd: 'sub' })] }],
    [{ steps: [good({ testsFrom: 'plan' })] }],
    [{ steps: [good({ coverageDir: '.artifacts/elsewhere' })] }],
    [{ steps: [good({ coverageDir: '{out}/../x' })] }],
    // A file from before the run would stand for the one the command did not write.
    [{ steps: [planStep({}, { runPlan: '.artifacts/run-plan.json' })] }],
    [{ steps: [good({ outputs: ['.artifacts/notes.json'] })] }],
    [{ steps: [good({ outputs: ['good.test.mjs'] })] }],
    [{ steps: [good({ reuse: '.artifacts/none' })] }],
    [{ steps: [good({ reuse: 'docs' })] }],
    [{ steps: [{ id: 'base', base: 'no-such-ref' }] }],
    [
      {
        steps: [{ id: 'c', carry: { evidence: 'a', record: 'b', reviewId: '48312215-a69789d4' } }],
      },
    ],
    [
      {
        steps: [good(), { id: 'c', carry: { evidence: 'none.json', record: 'b', reviewId: 'x' } }],
      },
    ],
    [{ steps: [good()] }, { out: 'out' }],
    [{ steps: [good()] }, { out: '.artifacts/there' }],
    [{ steps: [good()] }, { out: '../outside' }],
    [{ steps: [good()] }, { header: 'no digest' }],
  ];
  for (const [spec, options] of bad) {
    const result = await start(root, spec, options).ended;
    assert.equal(
      result.code,
      2,
      `${JSON.stringify(spec)} ${JSON.stringify(options)} ${result.stdout}`,
    );
    assert.notEqual(result.stderr, '');
    assert.ok(!existsSync(join(root, dirname('.artifacts/r1/x'))), JSON.stringify(spec));
  }
  // A directory that is in no repository.
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'review-runner-none-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  mkdirSync(join(outside, '.artifacts'));
  const none = await start(outside, { steps: [good()] }).ended;
  assert.equal(none.code, 2, none.stdout);
  assert.ok(none.stderr.includes(`${outside} is not in a git repository`), none.stderr);
  assert.ok(!existsSync(join(outside, '.artifacts/r1')));
});

// OSS-RL P12 R12-4: the usage is printed on request, without the options a run needs.
test('-h and --help print the usage and end with exit 0 (OSS-RL P12 R12-4)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const run = (...args) =>
    spawnSync(process.execPath, [join(root, 'scripts/htyc.mjs'), 'common:review-runner', ...args], {
      cwd: tmpdir(),
      encoding: 'utf8',
    });
  for (const flag of ['-h', '--help']) {
    const { status, stdout, stderr } = run(flag);
    assert.equal(status, 0, `R12-4: ${flag}: ${stderr}`);
    assert.match(stdout, /^usage: review-runner --/u, `R12-4: ${flag} on stdout`);
    assert.equal(stderr, '');
    const [, place] = /^spec: .*?(scripts\/\S+\.mjs)/mu.exec(stdout) ?? [];
    assert.equal(
      place,
      'scripts/agents/common/review-runner.mjs',
      'R12-4: where the spec is described',
    );
    assert.match(readFileSync(join(root, place), 'utf8'), /^\/\/ Spec: \{/mu);
  }
  const unknown = run('--helq');
  assert.equal(unknown.status, 2, unknown.stdout);
  assert.equal(unknown.stdout, '');
});
