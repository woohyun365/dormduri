import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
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
import { join, resolve } from 'node:path';
import test from 'node:test';

// OSS-RL P8 8b R8b-2: the check a session runs before it sends a review. The checkout is stable when no other session's
// writer-active board line names it and its HEAD, branch and status stay the same for the whole window.
const tool = resolve(import.meta.dirname, '../../../agents/common/dispatch-stability.mjs');
const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args],
    { encoding: 'utf8' },
  ).trim();
const BOARD = [
  '# Checkout board',
  '',
  'one line = `<session> | <review-open or writer-active> | <work> | <time> | <checkout>`',
  'other | writer-active | work | 2026-12-25 00:00 | slot-b',
  'reviewer | review-open | task | 2026-12-25 00:00 | slot-a',
];

function fixture(t, board = BOARD) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'dispatch-stability-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, 'repo');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  writeFileSync(join(root, '.gitignore'), 'out/\n');
  writeFileSync(join(root, 'a.txt'), 'a\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'base');
  writeFileSync(join(root, 'a.txt'), 'changed\n');
  writeFileSync(join(base, 'board.md'), board.join('\n'));
  return { root, board: join(base, 'board.md') };
}

// Runs the tool on a short window; `change` runs once the tool says it holds its first reading.
async function check({ root, board }, { change, checkout = 'slot-a', seconds = '1' } = {}) {
  assert.ok(existsSync(tool), 'R8b-2: scripts/agents/common/dispatch-stability.mjs is not there');
  const child = spawn(
    process.execPath,
    [tool, '--board', board, '--checkout', checkout, '--seconds', seconds, '--out', 'out/s.json'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stdout = '';
  let stderr = '';
  let changed = false;
  child.stdout.on('data', (data) => {
    stdout += data;
    if (change && !changed && stdout.includes('watching')) {
      changed = true;
      change();
    }
  });
  child.stderr.on('data', (data) => (stderr += data));
  const [code] = await once(child, 'close');
  const path = join(root, 'out/s.json');
  return {
    code,
    stdout,
    stderr,
    record: existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null,
  };
}
const kinds = ({ record }) => record?.reasons.map(({ kind }) => kind);

test('a checkout that stays the same with no writer on the board is stable (R8b-2)', async (t) => {
  const run = await check(fixture(t));
  assert.equal(run.code, 0, run.stderr);
  assert.deepEqual(kinds(run), []);
  assert.equal(run.record.stable, true);
  assert.equal(run.record.checkout, 'slot-a');
  assert.equal(run.record.branch, 'main');
  assert.match(run.record.head, /^[0-9a-f]{40}$/u);
  assert.match(run.stdout, /^stable=yes /mu);
});

test('a writer-active line of the same checkout is not stable, another checkout or state is no matter (R8b-2)', async (t) => {
  const line = 'writer | writer-active | a | b in the work column | 2026-12-25 00:00 | slot-a';
  const run = await check(fixture(t, [...BOARD, line]));
  assert.equal(run.code, 1, run.stderr);
  assert.deepEqual(kinds(run), ['writer-active']);
  assert.match(run.record.reasons[0].detail, /^writer /u);
  assert.match(run.stdout, /^stable=no /mu);
});

test('a board line without a checkout column is the main checkout (R8b-2)', async (t) => {
  const f = fixture(t, [...BOARD, 'old | writer-active | work | 2026-12-25 00:00']);
  assert.deepEqual(kinds(await check(f, { checkout: 'main' })), ['writer-active']);
  assert.deepEqual(kinds(await check(f, { checkout: 'slot-a' })), []);
  // A `|` in the work column makes the line as long as one with a checkout: its last column is the time.
  const longer = fixture(t, [...BOARD, 'old | writer-active | a | b | 2026-12-25 00:00']);
  assert.deepEqual(kinds(await check(longer, { checkout: 'main' })), ['writer-active']);
});

// OSS-RL P8 8c, 8b review r3: a last column that is neither a checkout name nor the time of a line without one was read
// as `main` in silence, so the writer of `OSS-A` was looked for in the wrong checkout.
const NO_NAME =
  'neither a checkout name (lower-case letters, digits and -) nor a time (YYYY-MM-DD HH:MM)';
test('a checkout column that is no checkout name is told and still counts as main', async (t) => {
  const f = fixture(t, [
    ...BOARD,
    'upper | writer-active | work | 2026-12-25 00:00 | OSS-A',
    'under | review-open | work | 2026-12-25 00:00 | oss_a',
    'short | review-open | work | oss-b',
    'old | review-open | work | 2026-12-25 00:00',
    'longer | review-open | a | b | 2026-12-25 00:00',
  ]);
  const other = await check(f);
  assert.equal(other.code, 0, other.stdout);
  assert.deepEqual(
    other.record.notices,
    [
      {
        kind: 'checkout-name-unread',
        session: 'upper',
        column: 'OSS-A',
        reason: NO_NAME,
        readAs: 'main',
      },
      {
        kind: 'checkout-name-unread',
        session: 'under',
        column: 'oss_a',
        reason: NO_NAME,
        readAs: 'main',
      },
      // The name is one, but the line has a column less: the reason is the count.
      {
        kind: 'checkout-name-unread',
        session: 'short',
        column: 'oss-b',
        reason: 'the last of 4 columns, and a line with a checkout has 5',
        readAs: 'main',
      },
    ],
    '8b r3: notices',
  );
  assert.match(other.stdout, /^checkout-name-unread\tupper: "OSS-A" is neither .* main$/mu);
  assert.match(
    other.stdout,
    /^checkout-name-unread\tshort: "oss-b" is the last of 4 columns, .* main$/mu,
    'r1 m1-F5: the reason',
  );
  assert.match(other.stdout, /^stable=yes /mu);
  // The judgment stays: the line counts for `main`.
  const main = await check(f, { checkout: 'main' });
  assert.equal(main.code, 1);
  assert.deepEqual(kinds(main), ['writer-active']);
  assert.equal(main.record.notices.length, 3);
  // A board without such a line has no notice.
  assert.deepEqual((await check(fixture(t))).record.notices, []);
});

// OSS-RL P13 R13-4: a misspelled --checkout reads no line of the board, so no writer of the right one was looked for.
const notOnBoard = (checkout) => ({
  kind: 'checkout-not-on-board',
  checkout,
  reason: 'no line of the board has this checkout',
});
test('a checkout no board line has is told, and the judgment stays (OSS-RL P13 R13-4)', async (t) => {
  for (const [name, board, checkout] of [
    ['another name', BOARD, 'slot-z'],
    ['an empty board', [], 'slot-a'],
  ]) {
    const run = await check(fixture(t, board), { checkout });
    assert.equal(run.code, 0, `R13-4: ${name}: ${run.stderr}`);
    assert.deepEqual(kinds(run), []);
    assert.deepEqual(run.record.notices, [notOnBoard(checkout)], `R13-4: ${name}`);
    assert.match(
      run.stdout,
      new RegExp(`^checkout-not-on-board\\t${checkout}: .*spelling.*$`, 'mu'),
    );
    assert.match(run.stdout, /^stable=yes /mu);
  }
  const f = fixture(t);
  const changed = await check(f, {
    checkout: 'slot-z',
    change: () => writeFileSync(join(f.root, 'new.txt'), 'x\n'),
    seconds: '20',
  });
  assert.equal(changed.code, 1);
  assert.deepEqual(kinds(changed), ['status-changed']);
  assert.deepEqual(changed.record.notices, [notOnBoard('slot-z')]);
});

test('a checkout on the board and main without a line are not told (OSS-RL P13 R13-4 regression)', async (t) => {
  for (const [board, checkout] of [
    [BOARD, 'slot-a'],
    [BOARD, 'slot-b'],
    // A line without a checkout column is the checkout `main`, so no line says nothing about its name.
    [BOARD, 'main'],
    [[], 'main'],
  ]) {
    const run = await check(fixture(t, board), { checkout });
    assert.deepEqual(run.record.notices, [], `R13-4: ${checkout}`);
  }
});

for (const [name, kind, change] of [
  ['a new file', 'status-changed', ({ root }) => writeFileSync(join(root, 'new.txt'), 'x\n')],
  // The working tree stays as it is: only the index changes.
  ['git add alone', 'status-changed', ({ root }) => git(root, 'add', 'a.txt')],
  ['a new branch', 'branch-changed', ({ root }) => git(root, 'switch', '-q', '-c', 'next')],
  [
    'a commit of nothing',
    'head-changed',
    ({ root }) => git(root, 'commit', '-q', '--allow-empty', '-m', 'next'),
  ],
  [
    'a writer that arrives',
    'writer-active',
    ({ board }) =>
      writeFileSync(
        board,
        [...BOARD, 'late | writer-active | work | 2026-12-25 00:00 | slot-a'].join('\n'),
      ),
  ],
])
  test(`${name} within the window is not stable (R8b-2)`, async (t) => {
    const f = fixture(t);
    const run = await check(f, { change: () => change(f), seconds: '20' });
    assert.equal(run.code, 1, run.stderr);
    assert.deepEqual(kinds(run), [kind]);
    assert.match(run.record.reasons[0].at, /^\d{4}-\d\d-\d\dT/u);
  });

test('a detached HEAD has no branch and is stable (R8b-2)', async (t) => {
  const f = fixture(t);
  git(f.root, 'stash', '-q');
  git(f.root, 'switch', '-q', '--detach');
  const run = await check(f);
  assert.equal(run.code, 0, run.stderr);
  assert.equal(run.record.branch, null);
});

test('the check leaves the real index alone (R8b-2)', async (t) => {
  const f = fixture(t);
  // The same content with a new time: a status that refreshes the index would write it back.
  writeFileSync(join(f.root, '.gitignore'), 'out/\n');
  const before = readFileSync(join(f.root, '.git/index'));
  assert.equal((await check(f)).code, 0);
  assert.deepEqual(readFileSync(join(f.root, '.git/index')), before);
});

test('a missing option, board or repository is an input error (exit 2) (R8b-2)', async (t) => {
  assert.ok(existsSync(tool), 'R8b-2: scripts/agents/common/dispatch-stability.mjs is not there');
  const f = fixture(t);
  const outside = realpathSync(mkdtempSync(join(tmpdir(), 'dispatch-stability-none-')));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const good = ['--board', f.board, '--checkout', 'slot-a', '--out', 'out/s.json'];
  for (const [args, cwd = f.root] of [
    [good.slice(2)],
    [[...good.slice(0, 2), ...good.slice(4)]],
    [good.slice(0, 4)],
    [[...good, '--seconds', '0']],
    [[...good, '--seconds', 'x']],
    [[...good, 'extra']],
    [['--board', join(outside, 'absent.md'), ...good.slice(2)]],
    [['--board', f.board, '--checkout', 'Slot A', '--out', 'out/s.json']],
    [good, outside],
  ]) {
    const child = spawn(process.execPath, [tool, ...args], { cwd, stdio: 'ignore' });
    const [code] = await once(child, 'close');
    assert.equal(code, 2, JSON.stringify(args));
  }
});

// OSS-RL P12 R12-4: the usage is printed on request, without the options a run needs.
test('-h and --help print the usage and end with exit 0 (OSS-RL P12 R12-4)', () => {
  const root = resolve(import.meta.dirname, '../../../..');
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [join(root, 'scripts/htyc.mjs'), 'common:dispatch-stability', ...args],
      {
        cwd: tmpdir(),
        encoding: 'utf8',
      },
    );
  for (const flag of ['-h', '--help']) {
    const { status, stdout, stderr } = run(flag);
    assert.equal(status, 0, `R12-4: ${flag}: ${stderr}`);
    assert.match(stdout, /^usage: dispatch-stability --/u, `R12-4: ${flag} on stdout`);
    assert.equal(stderr, '');
  }
  const unknown = run('--helq');
  assert.equal(unknown.status, 2, unknown.stdout);
  assert.equal(unknown.stdout, '');
});
