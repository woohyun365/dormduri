import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { guardClaudeNativeFileWrite } from '../../../agents/claude/native-session.mjs';

const repo = resolve(import.meta.dirname, '../../../..');
const tool = resolve(repo, 'scripts/agents/claude/review-packet-open.mjs');
// Loaded inside each test so a missing tool fails that test with its own reason.
async function load() {
  assert.ok(existsSync(tool), 'scripts/agents/claude/review-packet-open.mjs exists');
  return import(tool);
}

const PACKETS = '.artifacts/state/claude-review-packets';
const TASKS = '.artifacts/state/claude-native';
// Built from the root name so the tracked guard on ignored plan paths does not read a plan path here.
const PLANS = '.plans';
const TARGET = `${PLANS}/sample-plan.md`;
const NOW = '2026-11-22T12:00:00.000Z';
const at = (time) => `2026-11-22T${time}:00.000Z`;

// A repository with review packets and reviewer task records in the shape the helper and the registry write: the
// inputs manifest (`files` keys, `copies[*].original`), the open and settled records beside the packet, and per task
// `task.json` with the packet line (Parent reviewer) or the packet id (native subject reviewer) and the marker files.
function registry(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'review-packet-open-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: root });
  mkdirSync(join(root, PACKETS), { recursive: true });
  mkdirSync(join(root, TASKS), { recursive: true });
  const packet = (reviewId, { files = {}, copies, open = true, settledBy, inputsText } = {}) => {
    const manifest = {
      schema: copies ? 'claude-review-inputs/v2' : 'claude-review-inputs/v1',
      reviewId,
      files,
    };
    if (copies) manifest.copies = copies;
    writeFileSync(
      join(root, PACKETS, `${reviewId}.inputs.json`),
      inputsText ?? JSON.stringify(manifest),
    );
    if (open)
      writeFileSync(
        join(root, PACKETS, `${reviewId}.open.json`),
        JSON.stringify({ reviewId, closedBy: `${reviewId}.settled.json` }),
      );
    if (settledBy)
      writeFileSync(
        join(root, PACKETS, `${reviewId}.settled.json`),
        JSON.stringify({
          taskId: settledBy,
          settledAt: at('11:30'),
          valid: true,
          observationErrors: [],
        }),
      );
  };
  const task = (
    reviewId,
    {
      native = false,
      role = 'knu_reviewer',
      issuedAt = at('10:00'),
      expiresAt = at('10:15'),
      launched = true,
      completed = false,
      invalid = false,
      taskRoot = root,
      taskId = randomUUID(),
    } = {},
  ) => {
    const dir = join(root, TASKS, taskId);
    mkdirSync(dir);
    const prompt = native
      ? 'Review the subject.'
      : `Review.\nKNU_REVIEW_PACKET_FILE:${PACKETS}/${reviewId}.json sha256:${'0'.repeat(64)}\nRead it first.`;
    writeFileSync(
      join(dir, 'task.json'),
      JSON.stringify({
        record: {
          version: 1,
          taskId,
          root: taskRoot,
          sessionId: randomUUID(),
          prompt,
          independentReview: native ? { packet: { packetId: `review-${reviewId}` } } : null,
          input: { nativeRequest: { issuedAt, expiresAt, task: { role } } },
        },
        invocation: { subagent_type: role, prompt },
      }),
    );
    if (launched) writeFileSync(join(dir, 'launch.json'), '{}');
    if (completed) writeFileSync(join(dir, 'completion.json'), '{}');
    if (invalid) writeFileSync(join(dir, 'observation-error.json'), '{"reason":"released"}');
    return taskId;
  };
  return { root, packet, task };
}

const bound = { files: { [TARGET]: `sha256:${'1'.repeat(64)}` } };
const copied = {
  files: {},
  copies: {
    [`${PACKETS}/b0000002-00000002.inputs/${TARGET}`]: {
      original: TARGET,
      digest: `sha256:${'2'.repeat(64)}`,
    },
  },
};

test('packets binding a path are open, closed or not open by the same-host review rule (P6 ③ Owner 1.4)', async (t) => {
  const { checkOpenPackets } = await load();
  const r = registry(t);
  // Closed: the settled record names the basis task.
  r.packet('a0000001-00000001', {
    ...bound,
    settledBy: r.task('a0000001-00000001', { completed: true }),
  });
  // Open: a v2 manifest binds the path through a copy and nothing settled the basis task.
  r.packet('b0000002-00000002', copied);
  r.task('b0000002-00000002');
  // A packet without an open record (written before the helper wrote one) is closed by the basis task's completion,
  // and open without it.
  r.packet('c0000003-00000003', { ...bound, open: false });
  r.task('c0000003-00000003', { completed: true });
  r.packet('c0000004-00000004', { ...bound, open: false });
  r.task('c0000004-00000004');
  // No basis task: the only reviewer task was released (observation-error.json), or it names another root.
  r.packet('d0000005-00000005', bound);
  r.task('d0000005-00000005', { invalid: true });
  r.packet('d0000006-00000006', bound);
  r.task('d0000006-00000006', { taskRoot: '/elsewhere/checkout' });
  // Registered again: the later task is the basis, so the earlier settlement no longer closes the packet. The task ids
  // sort against the issue order, so the basis comes from the issue time and not from the id.
  const earlier = r.task('e0000007-00000007', {
    issuedAt: at('09:00'),
    completed: true,
    taskId: 'ffffffff-0000-4000-8000-000000000007',
  });
  r.packet('e0000007-00000007', { ...bound, settledBy: earlier });
  r.task('e0000007-00000007', {
    issuedAt: at('11:00'),
    taskId: 'aaaaaaaa-0000-4000-8000-000000000007',
  });
  // A basis task that expired without a launch cannot be dispatched any more: counted apart, not open.
  r.packet('f0000008-00000008', bound);
  r.task('f0000008-00000008', { issuedAt: at('08:00'), expiresAt: at('08:15'), launched: false });
  // A native subject reviewer names the packet by its packet id.
  r.packet('a0000009-00000009', bound);
  r.task('a0000009-00000009', { native: true });
  // An unreadable manifest of an open packet may bind the path.
  r.packet('b000000a-0000000a', { inputsText: '{' });
  r.task('b000000a-0000000a');
  // A task of another role is no basis task (not open), and a manifest that binds another path is not listed.
  r.packet('c000000b-0000000b', bound);
  r.task('c000000b-0000000b', { role: 'knu_explorer' });
  r.packet('d000000c-0000000c', { files: { 'docs/other.md': `sha256:${'3'.repeat(64)}` } });
  r.task('d000000c-0000000c');

  const result = checkOpenPackets({
    root: r.root,
    paths: [TARGET],
    now: Date.parse(NOW),
    all: true,
  });
  assert.deepEqual(
    result.packets.map(({ reviewId, state }) => [reviewId, state]),
    [
      ['a0000001-00000001', 'closed'],
      ['a0000009-00000009', 'open'],
      ['b0000002-00000002', 'open'],
      ['b000000a-0000000a', 'open-unreadable-inputs'],
      ['c0000003-00000003', 'closed'],
      ['c0000004-00000004', 'open'],
      ['c000000b-0000000b', 'not-open'],
      ['d0000005-00000005', 'not-open'],
      ['d0000006-00000006', 'not-open'],
      ['e0000007-00000007', 'open'],
      ['f0000008-00000008', 'open-expired-unlaunched'],
    ],
  );
  assert.equal(result.summary.open, 5);
  assert.equal(result.summary.expiredUnlaunched, 1);
  // A directory path binds the files under it.
  const directory = checkOpenPackets({
    root: r.root,
    paths: [PLANS],
    now: Date.parse(NOW),
    all: true,
  });
  assert.equal(directory.packets.length, result.packets.length);
  assert.equal(
    checkOpenPackets({
      root: r.root,
      paths: [`${PLANS}/other.md`],
      now: Date.parse(NOW),
      all: true,
    }).packets.filter(({ state }) => state !== 'open-unreadable-inputs').length,
    0,
  );
});

test('the command line exits 1 when an open packet binds a path and 0 otherwise (P6 ③ Owner 1.4)', async (t) => {
  await load();
  const r = registry(t);
  r.packet('a0000001-00000001', {
    ...bound,
    settledBy: r.task('a0000001-00000001', { completed: true }),
  });
  r.packet('d000000c-0000000c', { files: { 'docs/other.md': `sha256:${'3'.repeat(64)}` } });
  r.task('d000000c-0000000c');
  const cli = (...args) =>
    spawnSync(process.execPath, [tool, ...args], { cwd: r.root, encoding: 'utf8' });
  const closed = cli('--paths', TARGET, '--now', NOW, '--all');
  assert.equal(closed.status, 0, closed.stderr);
  assert.match(closed.stdout, /a0000001-00000001\tclosed\t/u);
  const open = cli('--paths', `${TARGET},docs/other.md`, '--now', NOW, '--json', '--all');
  assert.equal(open.status, 1, open.stderr);
  assert.deepEqual(
    JSON.parse(open.stdout).packets.map(({ reviewId, state, boundPaths }) => [
      reviewId,
      state,
      boundPaths,
    ]),
    [
      ['a0000001-00000001', 'closed', [TARGET]],
      ['d000000c-0000000c', 'open', ['docs/other.md']],
    ],
  );
  for (const args of [
    [],
    [TARGET],
    ['--paths', TARGET, '--now', 'yesterday'],
    ['--paths', TARGET, '--bogus'],
  ]) {
    const refused = cli(...args);
    assert.equal(refused.status, 2, `${args.join(' ')}: ${refused.stdout}`);
    assert.ok(refused.stderr.length > 0, args.join(' '));
  }
});

// The tool reads the records the helper and the registry write, and the same-host review rule points at it.
test('the open packet rule names the tool and the tool reads the records the helper writes (P6 ③ Owner 1.4)', async () => {
  await load();
  const helper = readFileSync(
    resolve(repo, 'scripts/agents/claude/native-task-helper.mjs'),
    'utf8',
  );
  for (const name of ["'.open.json'", "'.settled.json'", "'.inputs.json'", '${REVIEW_PACKET_LINE}'])
    assert.ok(helper.includes(name), `helper writes ${name}`);
  const session = readFileSync(resolve(repo, 'scripts/agents/claude/native-session.mjs'), 'utf8');
  assert.ok(
    session.includes("REVIEW_PACKET_LINE = 'KNU_REVIEW_PACKET_FILE:'"),
    'the registry defines the packet file line',
  );
  for (const name of [
    "'observation-error.json'",
    "'completion.json'",
    "'launch.json'",
    "'attempt.json'",
  ])
    assert.ok(session.includes(name), `registry writes ${name}`);
  const rule = readFileSync(
    resolve(repo, 'docs/development/agent-workflows/adapters/claude-same-host-review.md'),
    'utf8',
  ).replace(/\s+/gu, ' ');
  assert.ok(
    rule.includes('`node scripts/htyc.mjs claude:review-packet-open --paths <경로>[,<경로>…]`'),
    'the open packet paragraph names the tool',
  );
});

// P6 ③ operator mutation sweep: registry and manifest shapes the first test left unguarded (sweep/survivors.md).
test('registry entries, expiry, manifest shapes and path errors keep the states and counts (P6 ③ sweep)', async (t) => {
  const { checkOpenPackets, main } = await load();
  // Without the packet and registry directories nothing is bound.
  const bare = realpathSync(mkdtempSync(join(tmpdir(), 'review-packet-open-')));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  assert.deepEqual(
    checkOpenPackets({ root: bare, paths: [TARGET], now: Date.parse(NOW) }).packets,
    [],
  );
  const r = registry(t);
  // Registry entries read first: a stray file, a task directory without task.json, two unreadable task records and a
  // reviewer task of another checkout root.
  writeFileSync(join(r.root, TASKS, '0-stray.txt'), '');
  mkdirSync(join(r.root, TASKS, '00000000-no-task-json'));
  for (const [name, text] of [
    ['00000001-unparsed', '{'],
    ['00000002-record-text', '{"record":"x"}'],
  ]) {
    mkdirSync(join(r.root, TASKS, name));
    writeFileSync(join(r.root, TASKS, name, 'task.json'), text);
  }
  r.task('a0000001-00000001', { taskRoot: '/elsewhere/checkout', taskId: '00000003-foreign' });
  // A packet read first whose manifest cannot be read and that is not open is counted, not listed.
  r.packet('00000000-00000000', { inputsText: '{' });
  // Expiry: a task expiring exactly now has not expired; a task without expiry never expires.
  r.packet('a0000001-00000001', bound);
  r.task('a0000001-00000001', { expiresAt: NOW, launched: false });
  r.packet('a0000002-00000002', bound);
  r.task('a0000002-00000002', { expiresAt: null, launched: false });
  // A manifest whose files is null binds through its copies; one key of several binds the packet.
  r.packet('a0000003-00000003', { files: null, copies: copied.copies });
  r.task('a0000003-00000003');
  r.packet('a0000004-00000004', {
    files: { 'docs/other.md': `sha256:${'3'.repeat(64)}`, [TARGET]: `sha256:${'1'.repeat(64)}` },
  });
  r.task('a0000004-00000004');
  const result = checkOpenPackets({
    root: r.root,
    paths: [TARGET],
    now: Date.parse(NOW),
    all: true,
  });
  assert.deepEqual(
    result.packets.map(({ reviewId, state }) => [reviewId, state]),
    [
      ['a0000001-00000001', 'open'],
      ['a0000002-00000002', 'open'],
      ['a0000003-00000003', 'open'],
      ['a0000004-00000004', 'open'],
    ],
  );
  assert.equal(result.summary.unreadableTasks, 2);
  assert.equal(result.summary.foreignTasks, 1);
  assert.equal(result.summary.unreadableInputs, 1);
  // An empty path entry and a path outside the repository are input errors returned as exit 2.
  for (const paths of [`${TARGET},`, '../outside.md']) {
    const errors = [];
    const code = main(['--paths', paths, '--root', r.root], {
      log: () => {},
      error: (line) => errors.push(line),
    });
    assert.equal(code, 2, paths);
    assert.equal(errors.length, 1, paths);
  }
});

// P6 ③ review round 1 (m2-F2·m1-F6): an unreadable registry task may be the basis task of any packet, so the check
// blocks (exit 1) instead of reading the packet as closed or not open.
test('an unreadable registry task blocks the check because its packet is unknown', async (t) => {
  const { checkOpenPackets, main } = await load();
  const r = registry(t);
  r.packet('a0000001-00000001', {
    ...bound,
    settledBy: r.task('a0000001-00000001', { completed: true, issuedAt: at('09:00') }),
  });
  const run = () => {
    const lines = [];
    const code = main(['--paths', TARGET, '--root', r.root], {
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
    });
    return { code, out: lines.join('\n') };
  };
  // Control: every task record is readable and the packet is closed.
  assert.equal(run().code, 0);
  // A task record cut short while it was written: the packet may have been registered again.
  mkdirSync(join(r.root, TASKS, 'ffffffff-cut-short'));
  writeFileSync(join(r.root, TASKS, 'ffffffff-cut-short', 'task.json'), '{"record":{"version":1,');
  const result = checkOpenPackets({ root: r.root, paths: [TARGET], now: Date.parse(NOW) });
  assert.equal(result.summary.unreadableTasks, 1);
  assert.equal(result.summary.blocking, true);
  const { code, out } = run();
  assert.equal(code, 1);
  assert.match(out, /unreadableTasks 1/u);
});

// The review index (OSS-RL P11, D-OSS-42): registration and settlement leave empty files whose names say which packet of
// this checkout a reviewer task reviews and which task closed a packet, and the file guard reads the records of the open
// packets only. The decisions below are the ones of the guard that read every record.
const INDEX = `${TASKS}/review-tasks`;
// The names of every checkout path's index folder.
function indexNames(root) {
  const list = (path) =>
    statSync(path, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(path) : [];
  const base = join(root, INDEX);
  return list(base)
    .flatMap((folder) => list(join(base, folder)))
    .sort();
}
const reviewName = (taskId, reviewId, issuedAt, expiresAt) =>
  `${taskId}.${reviewId}.${Date.parse(issuedAt)}.${expiresAt ? Date.parse(expiresAt) : 'never'}`;
// What the file guard answers for a main-thread write of the path: the review id it asks for, `task` for a running
// task, or null. It names an unreadable inputs manifest, and only that.
function asks(root, path = TARGET) {
  const { hookSpecificOutput: answer } = guardClaudeNativeFileWrite(
    { tool_name: 'Write', cwd: root, tool_input: { file_path: join(root, path) } },
    { root },
  );
  if (answer === undefined) return null;
  assert.equal(answer.permissionDecision, 'ask');
  const reason = answer.permissionDecisionReason;
  const reviewId = / open review packet (\S+) /u.exec(reason)?.[1];
  if (reviewId === undefined) return / native task /u.test(reason) ? 'task' : reason;
  const manifest = readFileSync(join(root, PACKETS, `${reviewId}.inputs.json`), 'utf8');
  assert.equal(/ inputs manifest unreadable/u.test(reason), manifest === '{', reason);
  return reviewId;
}
const closingRecord = (r, reviewId) => join(r.root, PACKETS, `${reviewId}.settled.json`);
// Each closing record is a second later than the one before: two written in a row can share the time the file system
// keeps, which two settlements cannot.
let settledAt = Date.parse(at('09:00')) / 1000;
function settle(r, reviewId, taskId, text = JSON.stringify({ taskId })) {
  writeFileSync(closingRecord(r, reviewId), text);
  settledAt += 1;
  utimesSync(closingRecord(r, reviewId), settledAt, settledAt);
}
const closedNames = (root) => indexNames(root).filter((name) => name.includes('.closed'));
const closedName = (r, reviewId, taskId) =>
  `${taskId}.${reviewId}.closed.${statSync(closingRecord(r, reviewId), { bigint: true }).mtimeNs}`;
const ID = 'a0000001-00000001';
const LATER = { issuedAt: at('11:00'), expiresAt: at('11:15') };
// Each row builds one packet's records in the order they happen. `note` stands between them where a registration of the
// new code would fill the index, and `close` settles as the new code does (the record, then its name).
const GUARD_ROWS = [
  ['an open review binds the path', ID, (r) => [r.packet(ID, bound), r.task(ID)]],
  ['an open review binds the original of a copy', ID, (r) => [r.packet(ID, copied), r.task(ID)]],
  [
    'an open review binds the path and another one',
    ID,
    (r) => [r.packet(ID, { files: { 'docs/other.md': 'sha256:1', ...bound.files } }), r.task(ID)],
  ],
  [
    'an open review binds a file under the path',
    ID,
    (r) => [r.packet(ID, { files: { [`${TARGET}/part.md`]: 'sha256:1' } }), r.task(ID)],
  ],
  [
    'an open review binds another path',
    null,
    (r) => [r.packet(ID, { files: { 'docs/other.md': 'sha256:1' } }), r.task(ID)],
  ],
  [
    'a native subject review binds the path',
    ID,
    (r) => [r.packet(ID, bound), r.task(ID, { native: true })],
  ],
  [
    'an open review with an unreadable inputs manifest',
    ID,
    (r) => [r.packet(ID, { inputsText: '{' }), r.task(ID)],
  ],
  [
    'a completed review not settled yet',
    ID,
    (r) => [r.packet(ID, bound), r.task(ID, { completed: true })],
  ],
  [
    'a settled review',
    null,
    (r, { close }) => [r.packet(ID, bound), close(ID, r.task(ID, { completed: true }))],
  ],
  [
    'a settled review with an unreadable inputs manifest',
    null,
    (r, { close }) => [
      r.packet(ID, { inputsText: '{' }),
      close(ID, r.task(ID, { completed: true })),
    ],
  ],
  ['a released review', null, (r) => [r.packet(ID, bound), r.task(ID, { invalid: true })]],
  [
    'a review never called and expired',
    null,
    (r) => [
      r.packet(ID, bound),
      r.task(ID, { launched: false, expiresAt: '2026-01-01T00:00:00.000Z' }),
    ],
  ],
  [
    'a review never called and not expired',
    ID,
    (r) => [
      r.packet(ID, bound),
      r.task(ID, { launched: false, expiresAt: '2999-01-01T00:00:00.000Z' }),
    ],
  ],
  [
    'a review never called without an expiry',
    ID,
    (r) => [r.packet(ID, bound), r.task(ID, { launched: false, expiresAt: null })],
  ],
  [
    'a settled review registered again',
    ID,
    (r, { note, close }) => [
      r.packet(ID, bound),
      close(ID, r.task(ID, { completed: true })),
      note(),
      r.task(ID, LATER),
    ],
  ],
  [
    'a review registered again and settled',
    null,
    (r, { note, close }) => [
      r.packet(ID, bound),
      r.task(ID, { completed: true }),
      note(),
      close(ID, r.task(ID, { ...LATER, completed: true })),
    ],
  ],
  [
    'a settled review registered again and released',
    null,
    (r, { note, close }) => [
      r.packet(ID, bound),
      close(ID, r.task(ID, { completed: true })),
      note(),
      r.task(ID, { ...LATER, invalid: true }),
    ],
  ],
  [
    'a settled review whose later task was settled as invalid',
    ID,
    (r, { note, close }) => [
      r.packet(ID, bound),
      close(ID, r.task(ID, { completed: true })),
      note(),
      close(ID, r.task(ID, { ...LATER, completed: true, invalid: true })),
    ],
  ],
  [
    'a closed review whose closing record is gone while its PASS waits to be written',
    ID,
    (r, { close }) => {
      r.packet(ID, bound);
      close(ID, r.task(ID, { completed: true }));
      rmSync(join(r.root, PACKETS, `${ID}.settled.json`));
    },
  ],
  [
    'a review whose PASS waits for the Parent to confirm it',
    null,
    (r) => {
      r.packet(ID, bound);
      const taskId = r.task(ID, { completed: true });
      writeFileSync(join(r.root, PACKETS, `${ID}.confirm.json`), JSON.stringify({ taskId }));
    },
  ],
  [
    'a completed review without an open record',
    null,
    (r) => [r.packet(ID, { ...bound, open: false }), r.task(ID, { completed: true })],
  ],
  [
    'a running review without an open record',
    ID,
    (r) => [r.packet(ID, { ...bound, open: false }), r.task(ID)],
  ],
  [
    'a review registered in another checkout',
    null,
    (r) => [r.packet(ID, bound), r.task(ID, { taskRoot: '/elsewhere/checkout' })],
  ],
  [
    'a task of another role',
    null,
    (r) => [r.packet(ID, bound), r.task(ID, { role: 'knu_explorer' })],
  ],
  [
    'an unreadable task record, one without a request and a task directory without one',
    null,
    (r) => {
      r.packet(ID, bound);
      for (const text of ['{', '{"record":{}}', undefined]) {
        const dir = join(r.root, TASKS, randomUUID());
        mkdirSync(dir);
        if (text) writeFileSync(join(dir, 'task.json'), text);
      }
    },
  ],
  [
    'the first open packet by name, after a settled one',
    'b0000002-00000002',
    (r, { close }) => [
      r.packet(ID, bound),
      close(ID, r.task(ID, { completed: true })),
      r.packet('c0000003-00000003', bound),
      r.task('c0000003-00000003'),
      r.packet('b0000002-00000002', bound),
      r.task('b0000002-00000002'),
    ],
  ],
];

test('the file guard decides the same without an index, with one filled at the end and with one kept as the records are written (R11-2)', async (t) => {
  const index = await load();
  const kept = {
    // The code before the index: no name is written.
    none: () => ({ note: () => {}, close: () => {}, end: () => {} }),
    // Records of that code, named by one later registration.
    migrated: (r) => ({
      note: () => {},
      close: () => {},
      end: () => index.noteReviewTasks?.(r.root),
    }),
    // The new code from the start.
    kept: (r) => ({
      note: () => index.noteReviewTasks?.(r.root),
      close: (reviewId) => index.noteReviewClosed?.(r.root, reviewId),
      end: () => index.noteReviewTasks?.(r.root),
    }),
    // The new code, whose last registration was before the last records: those have no name yet.
    mixed: (r) => ({
      note: () => index.noteReviewTasks?.(r.root),
      close: (reviewId) => index.noteReviewClosed?.(r.root, reviewId),
      end: () => {},
    }),
  };
  for (const [name, expected, plant] of GUARD_ROWS)
    for (const [mode, steps] of Object.entries(kept)) {
      const r = registry(t);
      const { note, close, end } = steps(r);
      plant(r, {
        note,
        close: (reviewId, taskId) => {
          settle(r, reviewId, taskId);
          close(reviewId);
        },
      });
      end();
      assert.equal(asks(r.root), expected, `${name} (${mode})`);
    }
});

// Without `all` the check lists the open packets only and reads their records only (OSS-RL 3.11 goal 11). What it lists
// and whether it blocks are what `all` says of them, whatever the index holds. `subjectOf` is what a registration gives:
// the subject a readable record reviews.
const subjectOf = (r) => (taskId) => {
  const { record } = JSON.parse(readFileSync(join(r.root, TASKS, taskId, 'task.json'), 'utf8'));
  return record.independentReview?.subjectTaskId ?? null;
};
const OPEN_STATES = ['open', 'open-unreadable-inputs'];
function sameOpen(checkOpenPackets, r, label) {
  const asked = { root: r.root, paths: [TARGET] };
  const { summary, packets } = checkOpenPackets(asked);
  const all = checkOpenPackets({ ...asked, all: true });
  const open = all.packets.filter(({ state }) => OPEN_STATES.includes(state));
  assert.deepEqual(packets, open, label);
  assert.deepEqual(
    summary,
    {
      packets: open.length,
      open: all.summary.open,
      blocking: all.summary.blocking,
      unreadableInputs: open.filter(({ state }) => state === 'open-unreadable-inputs').length,
      unreadableTasks: all.summary.unreadableTasks,
    },
    label,
  );
  return summary;
}
test('the check lists the open packets the full check lists, whatever the index holds (R10-10)', async (t) => {
  const { checkOpenPackets, noteReviewTasks, noteReviewClosed } = await load();
  const modes = {
    none: () => ({ note: () => {}, close: () => {}, end: () => {} }),
    migrated: (r) => ({
      note: () => {},
      close: () => {},
      end: () => noteReviewTasks(r.root, { subjectOf: subjectOf(r) }),
    }),
    kept: (r) => ({
      note: () => noteReviewTasks(r.root, { subjectOf: subjectOf(r) }),
      close: (reviewId) => noteReviewClosed(r.root, reviewId),
      end: () => noteReviewTasks(r.root, { subjectOf: subjectOf(r) }),
    }),
    mixed: (r) => ({
      note: () => noteReviewTasks(r.root, { subjectOf: subjectOf(r) }),
      close: (reviewId) => noteReviewClosed(r.root, reviewId),
      end: () => {},
    }),
  };
  for (const [name, , plant] of GUARD_ROWS)
    for (const [mode, steps] of Object.entries(modes)) {
      const r = registry(t);
      const { note, close, end } = steps(r);
      plant(r, {
        note,
        close: (reviewId, taskId) => {
          settle(r, reviewId, taskId);
          close(reviewId);
        },
      });
      end();
      sameOpen(checkOpenPackets, r, `${name} (${mode})`);
    }
});
test('a task record that changed since its name was written is read again (R10-10)', async (t) => {
  const { checkOpenPackets, noteReviewTasks } = await load();
  const named = (task) => {
    const r = registry(t);
    r.packet(ID, bound);
    const taskId = task(r);
    noteReviewTasks(r.root, { subjectOf: subjectOf(r) });
    assert.equal(sameOpen(checkOpenPackets, r, 'named').unreadableTasks, 0);
    return { r, taskId, record: join(r.root, TASKS, taskId, 'task.json') };
  };
  // A record that broke, or was replaced by another review, after it was named.
  const broken = named((r) => r.task(ID, { completed: true, role: 'knu_explorer' }));
  writeFileSync(broken.record, '{');
  const summary = sameOpen(checkOpenPackets, broken.r, 'broken since');
  assert.deepEqual([summary.unreadableTasks, summary.blocking], [1, true]);
  const replaced = named((r) => r.task(ID, { role: 'knu_explorer' }));
  const other = registry(t);
  const review = JSON.parse(
    readFileSync(join(other.root, TASKS, other.task(ID), 'task.json'), 'utf8'),
  );
  Object.assign(review.record, { taskId: replaced.taskId, root: replaced.r.root });
  writeFileSync(replaced.record, JSON.stringify(review));
  assert.equal(sameOpen(checkOpenPackets, replaced.r, 'replaced since').open, 1);
  // A record that is gone leaves its names behind.
  const gone = named((r) => r.task(ID));
  rmSync(gone.record);
  sameOpen(checkOpenPackets, gone.r, 'gone since');
});
test('the command line lists the closed packets with --all only (R10-10)', async (t) => {
  await load();
  const r = registry(t);
  r.packet('a0000001-00000001', bound);
  settle(r, 'a0000001-00000001', r.task('a0000001-00000001', { completed: true }));
  r.packet('b0000002-00000002', bound);
  r.task('b0000002-00000002');
  const cli = (...args) =>
    spawnSync(process.execPath, [tool, '--paths', TARGET, ...args], {
      cwd: r.root,
      encoding: 'utf8',
    });
  const open = cli();
  assert.equal(open.status, 1, open.stderr);
  assert.doesNotMatch(open.stdout, /a0000001-00000001/u);
  assert.match(open.stdout, /^b0000002-00000002\topen\t/mu);
  assert.match(
    open.stdout,
    /^packets 1 open 1 blocking true unreadableInputs 0 unreadableTasks 0$/mu,
  );
  const all = cli('--all');
  assert.equal(all.status, 1, all.stderr);
  assert.match(all.stdout, /^a0000001-00000001\tclosed\t/mu);
  assert.match(all.stdout, /^packets 2 open 1 blocking true .*closed 1 /mu);
});

// The subject names (goal 11): which subject the record of a task reviews, for as long as the record is the one read.
const subjectNames = (root) => indexNames(root).filter((name) => name.includes('.subject.'));
const subjectName = (r, taskId, subject) =>
  `${taskId}.subject.${subject}.${statSync(join(r.root, TASKS, taskId, 'task.json'), { bigint: true }).mtimeNs}`;
test('the index names the subject of every record a registration can read, and only the record it read (R10-10)', async (t) => {
  const { noteReviewTasks, tasksOfOtherSubjects } = await load();
  assert.equal(typeof tasksOfOtherSubjects, 'function', 'the subject names are read');
  const r = registry(t);
  const subject = randomUUID();
  const other = randomUUID();
  const reviewing = (subjectTaskId) => {
    const taskId = r.task(ID);
    const path = join(r.root, TASKS, taskId, 'task.json');
    const stored = JSON.parse(readFileSync(path, 'utf8'));
    stored.record.independentReview = { subjectTaskId };
    writeFileSync(path, JSON.stringify(stored));
    return taskId;
  };
  const plain = r.task(ID);
  const own = reviewing(subject);
  const others = reviewing(other);
  // No name: a record that cannot be read, a subject that is no task id, a record or a task directory that is a link.
  const unreadable = randomUUID();
  mkdirSync(join(r.root, TASKS, unreadable));
  writeFileSync(join(r.root, TASKS, unreadable, 'task.json'), '{');
  reviewing('../subject');
  const linked = reviewing(other);
  renameSync(join(r.root, TASKS, linked, 'task.json'), join(r.root, TASKS, linked, 'moved.json'));
  symlinkSync('moved.json', join(r.root, TASKS, linked, 'task.json'));
  const expected = [
    subjectName(r, plain, 'none'),
    subjectName(r, own, subject),
    subjectName(r, others, other),
  ].sort();
  noteReviewTasks(r.root);
  assert.deepEqual(subjectNames(r.root), [], 'a caller that reads no subject names none');
  assert.deepEqual([...tasksOfOtherSubjects(r.root, subject)], []);
  noteReviewTasks(r.root, { subjectOf: subjectOf(r) });
  assert.deepEqual(subjectNames(r.root), expected);
  assert.deepEqual([...tasksOfOtherSubjects(r.root, subject)].sort(), [plain, others].sort());
  assert.deepEqual([...tasksOfOtherSubjects(r.root, other)].sort(), [plain, own].sort());
  // A record written since is not the one the name stands for: it is read until the next registration names it.
  const path = join(r.root, TASKS, others, 'task.json');
  const stored = JSON.parse(readFileSync(path, 'utf8'));
  stored.record.independentReview = { subjectTaskId: subject };
  writeFileSync(path, JSON.stringify(stored));
  utimesSync(path, settledAt, settledAt);
  assert.deepEqual([...tasksOfOtherSubjects(r.root, subject)], [plain]);
  noteReviewTasks(r.root, { subjectOf: subjectOf(r) });
  assert.deepEqual(
    subjectNames(r.root),
    [
      subjectName(r, plain, 'none'),
      subjectName(r, own, subject),
      subjectName(r, others, subject),
    ].sort(),
  );
  // Another registration may drop the old name first: this one still writes its own.
  utimesSync(path, settledAt + 1, settledAt + 1);
  const old = subjectNames(r.root).find((name) => name.startsWith(others));
  noteReviewTasks(r.root, {
    subjectOf: (taskId) => {
      for (const folder of readdirSync(join(r.root, INDEX)))
        rmSync(join(r.root, INDEX, folder, old), { force: true });
      return subjectOf(r)(taskId);
    },
  });
  assert.ok(subjectNames(r.root).includes(subjectName(r, others, subject)));
  // So is a record that is a link now, or whose directory is one.
  renameSync(path, join(r.root, 'moved-task.json'));
  symlinkSync(join(r.root, 'moved-task.json'), path);
  assert.deepEqual([...tasksOfOtherSubjects(r.root, other)].sort(), [plain, own].sort());
  renameSync(join(r.root, TASKS, plain), join(r.root, 'moved-task'));
  symlinkSync(join(r.root, 'moved-task'), join(r.root, TASKS, plain));
  assert.deepEqual([...tasksOfOtherSubjects(r.root, other)], [own]);
  // And a record that is gone.
  rmSync(path);
  assert.deepEqual([...tasksOfOtherSubjects(r.root, other)], [own]);
  // Without the index every record is read.
  rmSync(join(r.root, INDEX), { recursive: true });
  assert.deepEqual([...tasksOfOtherSubjects(r.root, other)], []);
});

test('the index names every readable task of the registry and the task a packet was closed by (R11-3)', async (t) => {
  const { noteReviewTasks, noteReviewClosed } = await load();
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  const r = registry(t);
  r.packet(ID, bound);
  const first = r.task(ID, { completed: true });
  settle(r, ID, first);
  const again = r.task(ID, LATER);
  const never = r.task('b0000002-00000002', { native: true, expiresAt: null });
  const explorer = r.task('c0000003-00000003', { role: 'knu_explorer' });
  const foreign = r.task('d0000004-00000004', { taskRoot: '/elsewhere/checkout' });
  // Left without a name, so the guard keeps reading them: an unreadable record, one whose issue time a name cannot give
  // back, and one that names two packets.
  const broken = randomUUID();
  mkdirSync(join(r.root, TASKS, broken));
  writeFileSync(join(r.root, TASKS, broken, 'task.json'), '{');
  r.task(ID, { issuedAt: '2026-11-22T10:00:00Z' });
  const twice = r.task(ID);
  const path = join(r.root, TASKS, twice, 'task.json');
  const stored = JSON.parse(readFileSync(path, 'utf8'));
  stored.record.prompt += `\nKNU_REVIEW_PACKET_FILE:${PACKETS}/e0000005-00000005.json sha256:0\n`;
  writeFileSync(path, JSON.stringify(stored));
  const expected = [
    reviewName(first, ID, at('10:00'), at('10:15')),
    reviewName(again, ID, LATER.issuedAt, LATER.expiresAt),
    reviewName(never, 'b0000002-00000002', at('10:00'), null),
    `${explorer}.none`,
    `${foreign}.none`,
    closedName(r, ID, first),
  ].sort();
  noteReviewTasks(r.root);
  assert.deepEqual(indexNames(r.root), expected);
  // One folder, named by the checkout path, that only its user can read.
  const folder = createHash('sha256').update(r.root).digest('hex').slice(0, 16);
  assert.deepEqual(readdirSync(join(r.root, INDEX)), [folder]);
  const modeOf = (...names) => statSync(join(r.root, INDEX, ...names)).mode & 0o777;
  assert.deepEqual([modeOf(), modeOf(folder)], [0o700, 0o700]);
  assert.deepEqual([...new Set(expected.map((name) => modeOf(folder, name)))], [0o600]);
  // Asked again it changes nothing, and a later settlement moves the closed name to the task the record names.
  noteReviewTasks(r.root);
  assert.deepEqual(indexNames(r.root), expected);
  settle(r, ID, again);
  noteReviewClosed(r.root, ID);
  assert.deepEqual(closedNames(r.root), [closedName(r, ID, again)]);
});

test('a registration fills the closed name another code left out, and drops one of an earlier closing record (R11-3)', async (t) => {
  const { noteReviewTasks, noteReviewClosed } = await load();
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  // Named while it was open, then settled by code without the index.
  const late = registry(t);
  late.packet(ID, bound);
  const taskId = late.task(ID, { completed: true });
  noteReviewTasks(late.root);
  assert.deepEqual(closedNames(late.root), []);
  settle(late, ID, taskId);
  assert.equal(asks(late.root), null);
  noteReviewTasks(late.root);
  assert.deepEqual(closedNames(late.root), [closedName(late, ID, taskId)]);
  // Closed by the new code, then registered again twice and settled as invalid by code without the index: the earlier
  // task is the basis again, and the closing record does not name it.
  const moved = registry(t);
  moved.packet(ID, bound);
  const first = moved.task(ID, { completed: true });
  settle(moved, ID, first);
  noteReviewTasks(moved.root);
  noteReviewClosed(moved.root, ID);
  const second = moved.task(ID, { ...LATER, completed: true, invalid: true });
  const third = moved.task(ID, { ...LATER, completed: true, invalid: true });
  settle(moved, ID, second);
  assert.equal(asks(moved.root), ID);
  noteReviewTasks(moved.root);
  assert.deepEqual(closedNames(moved.root), [closedName(moved, ID, second)]);
  for (const taskId of [second, third])
    assert.ok(
      indexNames(moved.root).includes(reviewName(taskId, ID, LATER.issuedAt, LATER.expiresAt)),
    );
  assert.equal(asks(moved.root), ID);
  // A closing record that cannot be read closes nothing.
  const torn = registry(t);
  torn.packet(ID, bound);
  torn.task(ID, { completed: true });
  settle(torn, ID, null, '{');
  noteReviewTasks(torn.root);
  assert.deepEqual(closedNames(torn.root), []);
  assert.equal(asks(torn.root), ID);
});

test('a closing record written after its closed name is read again, whatever it says (R11-3)', async (t) => {
  const { noteReviewTasks, noteReviewClosed } = await load();
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  // Closed by the new code; code without the index, or a hand, then writes the closing record again.
  const closedThen = (later) => {
    const r = registry(t);
    r.packet(ID, bound);
    const first = r.task(ID, { completed: true });
    settle(r, ID, first);
    noteReviewTasks(r.root);
    noteReviewClosed(r.root, ID);
    assert.equal(asks(r.root), null);
    later(r, first);
    return asks(r.root);
  };
  const record = (r, taskId) => join(r.root, TASKS, taskId, 'task.json');
  const cases = [
    ['the same task settled again', null, (r, first) => settle(r, ID, first)],
    ['a record that cannot be read', ID, (r) => settle(r, ID, null, '{')],
    ['a record that is gone', ID, (r) => rmSync(closingRecord(r, ID))],
    [
      'a later task that is invalid by now',
      ID,
      (r) => {
        const taskId = r.task(ID, { ...LATER, completed: true, invalid: true });
        noteReviewTasks(r.root);
        settle(r, ID, taskId);
      },
    ],
    [
      'a later task whose record cannot be read',
      ID,
      (r) => {
        const taskId = r.task(ID, { ...LATER, completed: true });
        writeFileSync(record(r, taskId), '{');
        settle(r, ID, taskId);
      },
    ],
    [
      'a later task whose record is gone',
      ID,
      (r) => {
        const taskId = r.task(ID, { ...LATER, completed: true });
        noteReviewTasks(r.root);
        rmSync(record(r, taskId));
        settle(r, ID, taskId);
      },
    ],
  ];
  for (const [name, expected, later] of cases) assert.equal(closedThen(later), expected, name);
});

test('an index that is missing, no folder or holds unknown names leaves the decisions to the records (R11-3)', async (t) => {
  const index = await load();
  const SETTLED = 'b0000002-00000002';
  const store = () => {
    const r = registry(t);
    r.packet(ID, bound);
    r.task(ID);
    r.packet(SETTLED, { files: { 'docs/other.md': 'sha256:1' } });
    settle(r, SETTLED, r.task(SETTLED, { completed: true }));
    return r;
  };
  const decide = (r, state) => {
    assert.equal(asks(r.root), ID, `${state}: the open review`);
    assert.equal(asks(r.root, 'docs/other.md'), null, `${state}: the settled review`);
  };
  const folderOf = (r) => join(r.root, INDEX, readdirSync(join(r.root, INDEX))[0]);
  for (const [state, change] of [
    ['a file in the place of the index', (r) => writeFileSync(join(r.root, INDEX), '')],
    [
      'a file in the place of the folder of this checkout',
      (r) => {
        index.noteReviewTasks?.(r.root);
        const folder = folderOf(r);
        rmSync(folder, { recursive: true });
        writeFileSync(folder, '');
      },
    ],
  ]) {
    const r = store();
    if (index.noteReviewTasks || !state.includes('folder of this')) change(r);
    decide(r, state);
    // The next settlement or registration puts a folder there and writes its names.
    index.noteReviewClosed?.(r.root, SETTLED);
    if (index.noteReviewTasks) assert.equal(indexNames(r.root).length, 1, `${state}: settled`);
    decide(r, `${state}, then a settlement`);
    index.noteReviewTasks?.(r.root);
    if (index.noteReviewTasks) assert.equal(indexNames(r.root).length, 3, `${state}: registered`);
    decide(r, `${state}, then a registration`);
  }
  assert.equal(typeof index.noteReviewTasks, 'function', 'the review index is written');
  const r = store();
  index.noteReviewTasks(r.root);
  const [open] = readdirSync(folderOf(r)).filter((name) => name.includes(`.${ID}.`));
  const [taskId] = open.split('.');
  rmSync(join(folderOf(r), open));
  for (const name of [
    '.DS_Store',
    `${taskId}`,
    `${taskId}.none.bak`,
    `${taskId}.${ID}`,
    `${taskId}.${ID}.closed`,
    `${taskId}.${ID}.closed.yesterday`,
    `${taskId}.${ID}.yesterday.never`,
    `${taskId}.${ID}.999999999999999.never`,
  ])
    writeFileSync(join(folderOf(r), name), '');
  decide(r, 'unknown names');
  index.noteReviewTasks(r.root);
  assert.ok(readdirSync(folderOf(r)).includes(open), 'the next registration names the task');
  decide(r, 'unknown names beside the filled ones');
});

test('a settlement and a registration end when their names cannot be written, and the next one writes them (R11-3)', async (t) => {
  if (process.getuid?.() === 0) return t.skip('needs a user the directory mode holds back');
  const { noteReviewTasks, noteReviewClosed } = await load();
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  const r = registry(t);
  r.packet(ID, bound);
  const first = r.task(ID, { completed: true });
  noteReviewTasks(r.root);
  const names = indexNames(r.root);
  const folder = join(r.root, INDEX, readdirSync(join(r.root, INDEX))[0]);
  chmodSync(folder, 0o500);
  try {
    settle(r, ID, first);
    noteReviewClosed(r.root, ID);
    assert.equal(asks(r.root), null, 'the closing record is read');
    r.task(ID, LATER);
    noteReviewTasks(r.root);
    assert.equal(asks(r.root), ID, 'the task registered again is read');
    assert.deepEqual(indexNames(r.root), names, 'no name could be written');
  } finally {
    chmodSync(folder, 0o700);
  }
  noteReviewTasks(r.root);
  assert.equal(indexNames(r.root).length, names.length + 2);
  assert.deepEqual(closedNames(r.root), [closedName(r, ID, first)]);
  assert.equal(asks(r.root), ID);
});

test('names left by moved records and by another path of the checkout decide nothing (R11-3)', async (t) => {
  const { noteReviewTasks } = await load();
  // A task directory moved out of the registry keeps its name: the packet has no task any more.
  const r = registry(t);
  r.packet(ID, bound);
  const taskId = r.task(ID);
  noteReviewTasks?.(r.root);
  assert.equal(asks(r.root), ID);
  renameSync(join(r.root, TASKS, taskId), join(r.root, 'moved-task'));
  assert.equal(asks(r.root), null);
  // The record alone gone: no task either.
  renameSync(join(r.root, 'moved-task'), join(r.root, TASKS, taskId));
  renameSync(join(r.root, TASKS, taskId, 'task.json'), join(r.root, 'moved-task.json'));
  assert.equal(asks(r.root), null);
  renameSync(join(r.root, 'moved-task.json'), join(r.root, TASKS, taskId, 'task.json'));
  // The checkout at another path: its registration names this checkout's reviewer as no review of a packet there.
  const elsewhere = `${r.root}-moved`;
  t.after(() => rmSync(elsewhere, { recursive: true, force: true }));
  renameSync(r.root, elsewhere);
  assert.equal(asks(elsewhere), null);
  noteReviewTasks?.(elsewhere);
  assert.equal(asks(elsewhere), null);
  renameSync(elsewhere, r.root);
  assert.equal(asks(r.root), ID, 'back at its path the open review binds the write again');
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  assert.equal(readdirSync(join(r.root, INDEX)).length, 2, 'one folder per checkout path');
});

test('a link in the place of the index is replaced, not written through (R11-3)', async (t) => {
  const { noteReviewTasks } = await load();
  assert.equal(typeof noteReviewTasks, 'function', 'the review index is written');
  const r = registry(t);
  r.packet(ID, bound);
  r.task(ID);
  noteReviewTasks(r.root);
  const names = indexNames(r.root);
  const [folder] = readdirSync(join(r.root, INDEX));
  for (const path of [join(r.root, INDEX), join(r.root, INDEX, folder)]) {
    // The folder is moved out of the registry and linked back with its names.
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'review-index-outside-')));
    t.after(() => rmSync(outside, { recursive: true, force: true }));
    renameSync(path, join(outside, 'index'));
    symlinkSync(join(outside, 'index'), path);
    const linked = readdirSync(outside, { recursive: true });
    assert.equal(asks(r.root), ID);
    r.task(ID, LATER);
    noteReviewTasks(r.root);
    assert.ok(lstatSync(path).isDirectory(), 'a folder of this registry');
    assert.deepEqual(readdirSync(outside, { recursive: true }), linked);
    assert.ok(indexNames(r.root).length > names.length, 'every task has its name again');
    assert.equal(asks(r.root), ID);
  }
});

test('a task without an issue time and a closing record without a task are listed as null (R11-2)', async (t) => {
  const { checkOpenPackets } = await load();
  const r = registry(t);
  r.packet(ID, bound);
  const taskId = r.task(ID);
  const path = join(r.root, TASKS, taskId, 'task.json');
  const stored = JSON.parse(readFileSync(path, 'utf8'));
  delete stored.record.input.nativeRequest.issuedAt;
  delete stored.record.input.nativeRequest.expiresAt;
  writeFileSync(path, JSON.stringify(stored));
  settle(r, ID, undefined);
  const [listed] = checkOpenPackets({ root: r.root, paths: [TARGET] }).packets;
  assert.deepEqual([listed.state, listed.settledBy], ['open', null]);
  assert.deepEqual([listed.basisTask.taskId, listed.basisTask.issuedAt], [taskId, null]);
});
