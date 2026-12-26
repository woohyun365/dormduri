import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { claudeReviewInputs } from '../../../agents/claude/native-session.mjs';

// OSS-RL P8 8b R8b-3: the watch that runs beside a review. It hashes the files it is given and nothing else, and a
// listed file that changes is named with its time and makes the exit 1.
const tool = resolve(import.meta.dirname, '../../../agents/common/review-watch.mjs');
const digest = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-watch-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(join(root, 'out'));
  writeFileSync(join(root, 'a.md'), 'a\n');
  writeFileSync(join(root, 'b.md'), 'b\n');
  writeFileSync(join(root, 'other.md'), 'other\n');
  return root;
}
// A write in one step: a plain write empties the file first, and the watch may see that as a change of its own.
const replace = (root, path, text) => {
  writeFileSync(join(root, 'out/next'), text);
  renameSync(join(root, 'out/next'), join(root, path));
};
const manifest = (root, value) => {
  writeFileSync(join(root, 'inputs.json'), JSON.stringify(value));
  return ['--inputs', 'inputs.json'];
};

// `steps` run one by one: the first when the watch has started, the next after each change it reports. After the last one
// the watch ends on the done file (or the signal); without steps it ends once it has started.
async function watch(root, args, { steps = [], signal, seconds = '20', until = true } = {}) {
  assert.ok(existsSync(tool), 'R8b-3: scripts/agents/common/review-watch.mjs is not there');
  const child = spawn(
    process.execPath,
    [
      tool,
      '--out',
      'out/watch.json',
      '--seconds',
      seconds,
      '--interval',
      '0.05',
      ...(until ? ['--until', 'out/done'] : []),
      ...args,
    ],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stdout = '';
  let stderr = '';
  let taken = 0;
  child.stdout.on('data', (data) => {
    stdout += data;
    const reached = stdout.match(/^(?:watching|changed) /gmu)?.length ?? 0;
    while (taken < reached && taken <= steps.length) {
      if (taken < steps.length) steps[taken]();
      else if (signal) child.kill(signal);
      else if (until) writeFileSync(join(root, 'out/done'), '');
      taken += 1;
    }
  });
  child.stderr.on('data', (data) => (stderr += data));
  const [code] = await once(child, 'close');
  const path = join(root, 'out/watch.json');
  return {
    code,
    stdout,
    stderr,
    record: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null,
  };
}
const changed = ({ record }) => record?.changes.map(({ path }) => path);

test('listed files that stay the same end with exit 0 (R8b-3)', async (t) => {
  const run = await watch(fixture(t), ['a.md', 'b.md']);
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(changed(run), []);
  assert.equal(run.record.files, 2);
  assert.equal(run.record.endedBy, 'until');
});

test('a listed file that changes is named with its time and digests and exits 1 (R8b-3)', async (t) => {
  const root = fixture(t);
  const run = await watch(root, ['a.md', 'b.md'], {
    steps: [() => replace(root, 'b.md', 'changed\n')],
  });
  assert.equal(run.code, 1, run.stderr);
  assert.deepEqual(changed(run), ['b.md']);
  assert.equal(run.record.changes[0].from, digest('b\n'));
  assert.equal(run.record.changes[0].to, digest('changed\n'));
  assert.match(run.record.changes[0].at, /^\d{4}-\d\d-\d\dT/u);
  assert.match(run.stdout, /^changed \S+ b\.md$/mu);
});

test('a removed listed file is a change and a file put back stays one (R8b-3)', async (t) => {
  const root = fixture(t);
  const run = await watch(root, ['a.md'], {
    steps: [() => rmSync(join(root, 'a.md')), () => replace(root, 'a.md', 'a\n')],
  });
  assert.equal(run.code, 1, run.stderr);
  assert.deepEqual(
    run.record.changes.map(({ from, to }) => [from, to]),
    [
      [digest('a\n'), null],
      [null, digest('a\n')],
    ],
  );
});

test('a file that is not listed is not hashed or reported (R8b-3)', async (t) => {
  const root = fixture(t);
  const run = await watch(root, ['a.md'], {
    steps: [
      () => {
        replace(root, 'other.md', 'changed\n');
        replace(root, 'a.md', 'changed\n');
      },
    ],
  });
  assert.equal(run.code, 1, run.stderr);
  assert.deepEqual(changed(run), ['a.md']);
});

test('the watch does not report its own output file, listed or not (R8b-3)', async (t) => {
  const root = fixture(t);
  writeFileSync(join(root, 'out/watch.json'), 'earlier\n');
  const run = await watch(root, ['a.md', 'out/watch.json'], {
    steps: [() => replace(root, 'a.md', 'changed\n')],
  });
  assert.equal(run.code, 1, run.stderr);
  assert.deepEqual(changed(run), ['a.md']);
  assert.equal(run.record.files, 1);
});

test('the read paths of a review inputs manifest are compared with the digests it holds (R8b-3)', async (t) => {
  const root = fixture(t);
  writeFileSync(join(root, '.gitignore'), 'records/\n');
  for (const directory of ['records/unit', 'records/copies'])
    mkdirSync(join(root, directory), { recursive: true });
  writeFileSync(join(root, 'records/unit/plan.md'), 'plan\n');
  writeFileSync(join(root, 'records/unit/run.sh'), 'run\n', { mode: 0o755 });
  symlinkSync('plan.md', join(root, 'records/unit/link.md'));
  writeFileSync(join(root, 'records/copies/c.md'), 'copy\n');
  // The digests come from the code that registers a review: mode and bytes of a file, the text of a link.
  const files = claudeReviewInputs(root, ['records/unit']);
  const copy = claudeReviewInputs(root, ['records/copies'])['records/copies/c.md'];
  assert.equal(Object.keys(files).length, 3);
  assert.notEqual(files['records/unit/plan.md'], digest('plan\n'));
  const value = {
    schema: 'claude-review-inputs/v2',
    files,
    copies: { 'records/copies/c.md': { original: 'other.md', digest: copy } },
  };
  const again = async (args = []) => {
    rmSync(join(root, 'out/done'), { force: true });
    return watch(root, [...manifest(root, value), ...args]);
  };
  // A path the manifest holds keeps that digest when it is named too.
  const same = await again(['records/unit/plan.md', 'a.md']);
  assert.equal(same.code, 0, `${same.stdout}${same.stderr}`);
  assert.equal(same.record.files, 5);
  // Changed after the registration and before the watch began.
  writeFileSync(join(root, 'records/copies/c.md'), 'edited\n');
  const late = await again();
  assert.equal(late.code, 1, late.stderr);
  assert.deepEqual(changed(late), ['records/copies/c.md']);
  assert.equal(late.record.changes[0].from, copy);
  chmodSync(join(root, 'records/unit/run.sh'), 0o644);
  rmSync(join(root, 'records/unit/link.md'));
  symlinkSync('run.sh', join(root, 'records/unit/link.md'));
  assert.deepEqual(changed(await again()), [
    'records/unit/link.md',
    'records/unit/run.sh',
    'records/copies/c.md',
  ]);
});

test('the time limit and a signal end the watch with its record (R8b-3)', async (t) => {
  const limit = await watch(fixture(t), ['a.md'], { seconds: '0.3', until: false });
  assert.equal(limit.code, 0, limit.stderr);
  assert.equal(limit.record.endedBy, 'limit');
  const root = fixture(t);
  const signal = await watch(root, ['a.md'], {
    signal: 'SIGTERM',
    until: false,
    steps: [() => replace(root, 'a.md', 'changed\n')],
  });
  assert.equal(signal.code, 1, signal.stderr);
  assert.equal(signal.record.endedBy, 'signal');
});

test('a missing option or list, a directory or an unreadable manifest is an input error (exit 2) (R8b-3)', async (t) => {
  assert.ok(existsSync(tool), 'R8b-3: scripts/agents/common/review-watch.mjs is not there');
  const root = fixture(t);
  writeFileSync(join(root, 'bad.json'), '{}');
  const good = ['--out', 'out/w.json', '--seconds', '1'];
  for (const args of [
    [...good],
    ['--seconds', '1', 'a.md'],
    ['--out', 'out/w.json', 'a.md'],
    ['--out', 'out/w.json', '--seconds', '0', 'a.md'],
    [...good, '--interval', '0', 'a.md'],
    [...good, 'absent.md'],
    [...good, 'out'],
    [...good, 'out/w.json'],
    [...good, '--inputs', 'bad.json'],
    [...good, '--inputs', 'absent.json'],
    [...good, '--other', 'a.md'],
  ]) {
    const child = spawn(process.execPath, [tool, ...args], { cwd: root, stdio: 'ignore' });
    const [code] = await once(child, 'close');
    assert.equal(code, 2, JSON.stringify(args));
  }
});

// OSS-RL P8 8c, 8b review r3: a named file that is there and cannot be read had no digest to compare with, so a watch
// that saw nothing of it ended as unchanged.
test(
  'a named file that cannot be read at the start is an input error (exit 2)',
  { skip: process.getuid?.() === 0 && 'root reads every file' },
  async (t) => {
    const root = fixture(t);
    chmodSync(join(root, 'b.md'), 0);
    const run = await watch(root, ['a.md', 'b.md'], { seconds: '0.3', until: false });
    assert.equal(run.code, 2, `8b r3: ${run.stdout}${run.stderr}`);
    assert.match(run.stderr, /^b\.md: /u);
    assert.equal(run.record, null, 'no record of a watch that did not start');
  },
);

test('a watch outside a git repository is an input error (exit 2) (R8b-3)', async (t) => {
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'review-watch-none-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, 'a.md'), 'a\n');
  for (const [cwd, args] of [
    [outside, []],
    [fixture(t), ['--root', outside]],
  ]) {
    const run = await watch(cwd, [...args, 'a.md'], { seconds: '0.3', until: false });
    assert.equal(run.code, 2, run.stdout);
    assert.ok(run.stderr.includes(`${outside} is not in a git repository`), run.stderr);
  }
});

// OSS-RL P12 R12-4: the usage is printed on request, without the options a run needs.
test('-h and --help print the usage and end with exit 0 (OSS-RL P12 R12-4)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const run = (...args) =>
    spawnSync(process.execPath, [join(root, 'scripts/htyc.mjs'), 'common:review-watch', ...args], {
      cwd: tmpdir(),
      encoding: 'utf8',
    });
  for (const flag of ['-h', '--help']) {
    const { status, stdout, stderr } = run(flag);
    assert.equal(status, 0, `R12-4: ${flag}: ${stderr}`);
    assert.match(stdout, /^usage: review-watch --/u, `R12-4: ${flag} on stdout`);
    assert.equal(stderr, '');
  }
  const unknown = run('--helq');
  assert.equal(unknown.status, 2, unknown.stdout);
  assert.equal(unknown.stdout, '');
});
