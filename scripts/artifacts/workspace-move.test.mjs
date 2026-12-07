import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import { planUnitRule, workspaceRoot } from './workspace-layout.mjs';

const repoRoot = resolve(import.meta.dirname, '../..');
const TOOL = resolve(import.meta.dirname, 'workspace-move.mjs');
// Loaded inside each test so a missing tool fails that test with its own reason.
async function load() {
  assert.ok(existsSync(TOOL), 'scripts/artifacts/workspace-move.mjs exists');
  return import(TOOL);
}

// Root paths come from the manifest, so no root literal is written here.
const PLANS = workspaceRoot('plans').path;
const ARTIFACTS = workspaceRoot('artifacts').path;
const EVIDENCE = workspaceRoot('artifact-plans').path;
const STATE = workspaceRoot('state').path;
const LOCAL = workspaceRoot('local-docs').path;
const { planFile: PLAN_FILE, workDirectory: WORK } = planUnitRule();
const FINISHED = `${PLANS}/finished`;
const BOUNDED = `${EVIDENCE}/umbrella-one/bounded-one`;
const OWN = `${EVIDENCE}/umbrella-one/umbrella-one`;
const LOCKS = `${OWN}/2026-12-07/conductor/locks`;
const NEW_UNIT = `${PLANS}/umbrella-one/bounded-one`;
const plan = (id, body) => `# ${id}\n\n- Plan ID: ${id}\n- Status: active\n\n## Work\n\n${body}`;

function write(root, path, content) {
  mkdirSync(dirname(resolve(root, path)), { recursive: true });
  writeFileSync(resolve(root, path), content);
}
const read = (root, path) => readFileSync(resolve(root, path), 'utf8');
const sha = (root, path) =>
  createHash('sha256')
    .update(readFileSync(resolve(root, path)))
    .digest('hex');

// Every file below the root but .git, with its content digest; directories are listed apart.
function tree(root) {
  const files = {},
    directories = [];
  const visit = (path) => {
    for (const name of readdirSync(resolve(root, path)).sort()) {
      const child = path ? `${path}/${name}` : name;
      if (child === '.git') continue;
      if (lstatSync(resolve(root, child)).isDirectory()) {
        directories.push(child);
        visit(child);
      } else files[child] = sha(root, child);
    }
  };
  visit('');
  return { files, directories };
}

// A git repository with this checkout's ignore files, an umbrella and a bounded plan in the old shape, their evidence,
// a fixed lifecycle document, a coordination document and a done note that link into what moves.
function fixture(t) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), 'knu-workspace-move-')));
  const outside = realpathSync(mkdtempSync(resolve(tmpdir(), 'knu-workspace-move-out-')));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
  spawnSync('git', ['init', '-q'], { cwd: root });
  write(root, '.gitignore', read(repoRoot, '.gitignore'));
  write(root, `${ARTIFACTS}/.gitignore`, read(repoRoot, `${ARTIFACTS}/.gitignore`));
  write(
    root,
    `${PLANS}/umbrella-one-plan.md`,
    plan(
      'umbrella-one',
      `[result](../${BOUNDED}/p1/result.md) and [bounded](supporting/umbrella-one/bounded-one-plan.md#work).\n`,
    ),
  );
  write(
    root,
    `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
    plan(
      'bounded-one',
      `[result](../../../${BOUNDED}/p1/result.md)\n\n[umbrella](../../umbrella-one-plan.md)\n\n` +
        '`../../umbrella-one-plan.md` in code stays.\n',
    ),
  );
  write(root, `${PLANS}/README.md`, '# Plans\n\n[umbrella](umbrella-one-plan.md)\n');
  write(root, `${FINISHED}/old-plan.md`, `# Old\n\n[result](../../${BOUNDED}/p1/result.md)\n`);
  write(root, `${BOUNDED}/p1/result.md`, 'result\n');
  write(root, `${BOUNDED}/p1/notes.md`, `[plan](../../../../../${PLANS}/umbrella-one-plan.md)\n`);
  write(root, `${BOUNDED}/p1/run.log`, 'run\n');
  write(root, `${OWN}/2026-12-06/note.md`, 'note\n');
  write(root, `${OWN}/2026-12-07/conductor/board.md`, 'board\n');
  write(root, `${LOCKS}/heavy-check/owner`, 'owner\n');
  write(root, `${EVIDENCE}/umbrella-one/bounded-two/p1/a.md`, 'a\n');
  write(
    root,
    `${LOCAL}/handoff/note.md`,
    `[bounded](../../${PLANS}/supporting/umbrella-one/bounded-one-plan.md)\n`,
  );
  write(root, `${LOCAL}/done/old-note.md`, `[result](../../${BOUNDED}/p1/result.md)\n`);
  write(outside, 'owner-decisions.md', '묶음 M1 승인\n');
  const spec = {
    schema: 'workspace-move-spec/v1',
    bundle: 'M1',
    moves: [
      {
        from: `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        to: `${NEW_UNIT}/${PLAN_FILE}`,
      },
      { from: `${PLANS}/umbrella-one-plan.md`, to: `${PLANS}/umbrella-one/${PLAN_FILE}` },
      { from: BOUNDED, to: `${NEW_UNIT}/${WORK}` },
      { from: OWN, to: `${PLANS}/umbrella-one/${WORK}` },
      {
        from: `${EVIDENCE}/umbrella-one/bounded-two`,
        to: `${PLANS}/umbrella-one/renamed-two/${WORK}`,
      },
    ],
    exclude: [LOCKS],
    documents: [`${LOCAL}/handoff/note.md`],
    scan: [`${LOCAL}/done`],
  };
  write(outside, 'spec.json', JSON.stringify(spec));
  return {
    root,
    outside,
    spec,
    specPath: resolve(outside, 'spec.json'),
    approval: resolve(outside, 'owner-decisions.md'),
    receipt: resolve(outside, 'receipt'),
  };
}

const cli = (...args) =>
  spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', cwd: repoRoot });

test('the dry-run is the same twice and shows sizes, incoming links, rewrites, the excluded locks and the off-model move apart (P1d 7 RED 1)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  const before = tree(f.root);
  const first = planMove(f.root, f.spec);
  assert.deepEqual(planMove(f.root, f.spec), first, 'P1d 7 RED 1: same input, same dry-run');
  assert.match(first.digest, /^[0-9a-f]{64}$/u);
  assert.deepEqual(tree(f.root), before, 'the dry-run changes nothing');
  assert.deepEqual(
    first.moves.map(({ from, kind }) => [from, kind]),
    [
      [f.spec.moves[0].from, 'plan-file'],
      [f.spec.moves[1].from, 'plan-file'],
      [BOUNDED, 'model'],
      [OWN, 'model'],
      [`${EVIDENCE}/umbrella-one/bounded-two`, 'off-model'],
    ],
  );
  assert.deepEqual(first.offModel, [
    {
      from: `${EVIDENCE}/umbrella-one/bounded-two`,
      to: `${PLANS}/umbrella-one/renamed-two/${WORK}`,
      expected: `${PLANS}/umbrella-one/bounded-two/${WORK}`,
    },
  ]);
  const bounded = first.moves[2];
  assert.equal(bounded.files, 3);
  assert.equal(
    bounded.bytes,
    'result\n'.length + 'run\n'.length + read(f.root, `${BOUNDED}/p1/notes.md`).length,
  );
  // Links from the umbrella and bounded plans, the fixed lifecycle document and the done note; notes.md moves with it.
  assert.equal(bounded.incomingLinks, 4);
  assert.equal(first.moves[0].incomingLinks, 2);
  assert.equal(first.moves[1].incomingLinks, 2);
  // The locks directory stays: the move is split around it.
  assert.deepEqual(first.excluded, [LOCKS]);
  assert.deepEqual(first.moves[3].renames, [
    { from: `${OWN}/2026-12-06`, to: `${PLANS}/umbrella-one/${WORK}/2026-12-06` },
    {
      from: `${OWN}/2026-12-07/conductor/board.md`,
      to: `${PLANS}/umbrella-one/${WORK}/2026-12-07/conductor/board.md`,
    },
  ]);
  assert.equal(first.moves[3].files, 2);
  assert.deepEqual(
    first.rewrites.map(({ file, at, line, from, to }) => [file, at, line, from, to]),
    [
      [
        `${LOCAL}/handoff/note.md`,
        `${LOCAL}/handoff/note.md`,
        1,
        `../../${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        `../../${NEW_UNIT}/${PLAN_FILE}`,
      ],
      [
        `${PLANS}/README.md`,
        `${PLANS}/README.md`,
        3,
        'umbrella-one-plan.md',
        `umbrella-one/${PLAN_FILE}`,
      ],
      [
        `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        `${NEW_UNIT}/${PLAN_FILE}`,
        8,
        `../../../${BOUNDED}/p1/result.md`,
        `${WORK}/p1/result.md`,
      ],
      [
        `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        `${NEW_UNIT}/${PLAN_FILE}`,
        10,
        '../../umbrella-one-plan.md',
        `../${PLAN_FILE}`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        `${PLANS}/umbrella-one/${PLAN_FILE}`,
        8,
        `../${BOUNDED}/p1/result.md`,
        `bounded-one/${WORK}/p1/result.md`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        `${PLANS}/umbrella-one/${PLAN_FILE}`,
        8,
        'supporting/umbrella-one/bounded-one-plan.md#work',
        `bounded-one/${PLAN_FILE}#work`,
      ],
    ],
  );
  // A fixed lifecycle document, a done note and evidence Markdown are read, never rewritten.
  for (const path of [
    `${FINISHED}/old-plan.md`,
    `${LOCAL}/done/old-note.md`,
    `${BOUNDED}/p1/notes.md`,
  ])
    assert.ok(!first.rewrites.some(({ file }) => file === path), path);
  assert.deepEqual(first.conflicts, []);
  // The TSV view of the same dry-run is the same twice too.
  const tsv = cli('plan', '--spec', f.specPath, '--root', f.root, '--format', 'tsv');
  assert.equal(tsv.status, 0, tsv.stderr);
  assert.equal(
    cli('plan', '--spec', f.specPath, '--root', f.root, '--format', 'tsv').stdout,
    tsv.stdout,
  );
  assert.deepEqual(
    [
      ...new Set(
        tsv.stdout
          .trim()
          .split('\n')
          .map((line) => line.split('\t')[0]),
      ),
    ],
    ['digest', 'move', 'rename', 'excluded', 'off-model', 'rewrite'],
  );
  const json = cli('plan', '--spec', f.specPath, '--root', f.root);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), first);
});

test('apply renames and rewrites only current documents, evidence stays byte for byte, and revert restores both (P1d 7 RED 2)', async (t) => {
  const { applyMove, planMove, revertMove } = await load();
  const f = fixture(t);
  const before = tree(f.root);
  const dry = planMove(f.root, f.spec);
  const notes = sha(f.root, `${BOUNDED}/p1/notes.md`);
  const result = applyMove(f.root, f.spec, {
    approval: f.approval,
    digest: dry.digest,
    receipt: f.receipt,
  });
  assert.equal(result.status, 'applied', 'P1d 7 RED 2');
  assert.ok(!existsSync(resolve(f.root, BOUNDED)));
  assert.equal(
    sha(f.root, `${NEW_UNIT}/${WORK}/p1/notes.md`),
    notes,
    'evidence Markdown is not rewritten',
  );
  assert.equal(read(f.root, `${NEW_UNIT}/${WORK}/p1/run.log`), 'run\n');
  assert.ok(existsSync(resolve(f.root, `${LOCKS}/heavy-check/owner`)), 'the excluded locks stay');
  assert.ok(
    existsSync(resolve(f.root, `${PLANS}/umbrella-one/${WORK}/2026-12-07/conductor/board.md`)),
  );
  assert.match(read(f.root, `${NEW_UNIT}/${PLAN_FILE}`), /\[result\]\(work\/p1\/result\.md\)/u);
  assert.match(read(f.root, `${NEW_UNIT}/${PLAN_FILE}`), /\[umbrella\]\(\.\.\/plan\.md\)/u);
  assert.match(
    read(f.root, `${NEW_UNIT}/${PLAN_FILE}`),
    /`\.\.\/\.\.\/umbrella-one-plan\.md` in code stays/u,
  );
  assert.match(read(f.root, `${PLANS}/README.md`), /\(umbrella-one\/plan\.md\)/u);
  assert.match(read(f.root, `${LOCAL}/handoff/note.md`), /umbrella-one\/bounded-one\/plan\.md\)/u);
  // Documents that are not rewritten keep their bytes; their new broken links are only listed in the receipt.
  for (const path of [`${FINISHED}/old-plan.md`, `${LOCAL}/done/old-note.md`])
    assert.equal(sha(f.root, path), before.files[path], path);
  const receipt = JSON.parse(read(f.receipt, 'receipt.json'));
  assert.equal(receipt.digest, dry.digest);
  assert.equal(receipt.approval.sha256, sha(f.outside, 'owner-decisions.md'));
  assert.deepEqual(
    receipt.table,
    f.spec.moves.map(({ from, to }) => ({ from, to })),
  );
  assert.deepEqual(
    receipt.documents.map(({ path }) => path),
    [
      `${LOCAL}/handoff/note.md`,
      `${PLANS}/README.md`,
      `${NEW_UNIT}/${PLAN_FILE}`,
      `${PLANS}/umbrella-one/${PLAN_FILE}`,
    ],
  );
  for (const document of receipt.documents) {
    assert.equal(sha(f.root, document.path), document.after);
    assert.equal(sha(f.receipt, document.backup), document.before);
  }
  assert.deepEqual(receipt.references.rewritten, []);
  assert.ok(
    receipt.references.other.some(({ file }) => file === `${FINISHED}/old-plan.md`),
    JSON.stringify(receipt.references.other),
  );
  assert.ok(receipt.references.other.some(({ file }) => file === `${LOCAL}/done/old-note.md`));

  const reverted = revertMove(f.root, { receipt: f.receipt });
  assert.equal(reverted.status, 'reverted');
  const after = tree(f.root);
  assert.deepEqual(after.files, before.files, 'revert restores renames and documents');
  // Nothing is deleted: directories made for the targets stay, empty.
  assert.ok(after.directories.includes(NEW_UNIT));
  assert.ok(after.directories.includes(`${PLANS}/umbrella-one/${WORK}/2026-12-07/conductor`));
  assert.ok(existsSync(resolve(f.receipt, 'revert.json')));
  assert.throws(() => revertMove(f.root, { receipt: f.receipt }), /already reverted/u);
});

test('apply refuses a wrong digest, a missing approval, an existing target, an open packet or native task on a moved path and another file system (P1d 7 RED 3)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const { digest } = planMove(f.root, f.spec);
  const options = { approval: f.approval, digest, receipt: f.receipt };
  const unchanged = (label) => {
    assert.ok(existsSync(resolve(f.root, BOUNDED)), label);
    assert.ok(!existsSync(f.receipt), label);
  };
  assert.throws(() => applyMove(f.root, f.spec, { ...options, digest: '0'.repeat(64) }), /digest/u);
  unchanged('digest');
  assert.throws(
    () => applyMove(f.root, f.spec, { ...options, approval: resolve(f.outside, 'missing.md') }),
    /approval/u,
  );
  unchanged('approval');

  // Another file system: the target's nearest directory has another device than the source.
  assert.throws(
    () =>
      applyMove(f.root, f.spec, {
        ...options,
        device: (path) => (path.startsWith(resolve(f.root, EVIDENCE)) ? 1 : 2),
      }),
    /file system/u,
  );
  unchanged('device');

  // An open review packet whose inputs bind a moved path.
  const packets = `${STATE}/claude-review-packets`;
  const tasks = `${STATE}/claude-native`;
  const reviewId = 'b0000001-00000001';
  write(
    f.root,
    `${packets}/${reviewId}.inputs.json`,
    JSON.stringify({
      schema: 'claude-review-inputs/v1',
      reviewId,
      files: { [`${BOUNDED}/p1/result.md`]: `sha256:${'1'.repeat(64)}` },
    }),
  );
  write(f.root, `${packets}/${reviewId}.open.json`, JSON.stringify({ reviewId }));
  const task = (id, { prompt = 'Read.', readScope = [], completed = false } = {}) => {
    write(
      f.root,
      `${tasks}/${id}/task.json`,
      JSON.stringify({
        record: {
          version: 1,
          taskId: id,
          root: f.root,
          prompt,
          input: {
            nativeRequest: {
              issuedAt: '2026-12-07T10:00:00.000Z',
              expiresAt: '2026-12-07T10:15:00.000Z',
              task: { role: 'knu_reviewer', readScope, writeScope: [] },
            },
          },
        },
      }),
    );
    write(f.root, `${tasks}/${id}/launch.json`, '{}');
    if (completed) write(f.root, `${tasks}/${id}/completion.json`, '{}');
  };
  const reviewer = randomUUID();
  task(reviewer, {
    prompt: `Review.\nKNU_REVIEW_PACKET_FILE:${packets}/${reviewId}.json sha256:${'0'.repeat(64)}\n`,
  });
  assert.throws(() => applyMove(f.root, f.spec, options), /open review packet b0000001-00000001/u);
  unchanged('packet');
  write(f.root, `${tasks}/${reviewer}/completion.json`, '{}');
  write(f.root, `${packets}/${reviewId}.settled.json`, JSON.stringify({ taskId: reviewer }));

  // An open native task that reads a moved path; a completed one does not hold it.
  const reader = randomUUID();
  task(reader, { readScope: [`${PLANS}/supporting/umbrella-one/bounded-one-plan.md`] });
  task(randomUUID(), { readScope: [BOUNDED], completed: true });
  assert.throws(
    () => applyMove(f.root, f.spec, options),
    new RegExp(`open native task ${reader}`, 'u'),
  );
  unchanged('task');
  write(f.root, `${tasks}/${reader}/completion.json`, '{}');

  // A target that exists is a conflict: the dry-run shows it and apply refuses.
  write(f.root, `${NEW_UNIT}/${PLAN_FILE}`, 'taken\n');
  const conflicted = planMove(f.root, f.spec);
  assert.deepEqual(conflicted.conflicts, [
    { from: f.spec.moves[0].from, to: `${NEW_UNIT}/${PLAN_FILE}`, reason: 'target-exists' },
  ]);
  assert.throws(
    () => applyMove(f.root, f.spec, { ...options, digest: conflicted.digest }),
    /target-exists/u,
  );
  unchanged('conflict');
});

test('a new violation in a rewritten document undoes the apply; one in a document left alone is only listed (P1d 7 RED 4)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  // An ignored evidence file the umbrella plan names is absent: unavailable now, a broken link once the rewritten link
  // names a tracked place.
  write(
    f.root,
    `${PLANS}/umbrella-one-plan.md`,
    plan('umbrella-one', `[missing](../${EVIDENCE}/umbrella-one/bounded-two/missing.md)\n`),
  );
  const spec = {
    ...f.spec,
    moves: [{ from: `${EVIDENCE}/umbrella-one/bounded-two`, to: 'docs/moved/bounded-two' }],
  };
  const before = tree(f.root);
  const { digest } = planMove(f.root, spec);
  assert.throws(
    () => applyMove(f.root, spec, { approval: f.approval, digest, receipt: f.receipt }),
    /new violation in a rewritten document: .*umbrella-one-plan\.md:8 broken-link/u,
    'P1d 7 RED 4',
  );
  assert.deepEqual(tree(f.root).files, before.files, 'the apply is undone');
  assert.equal(JSON.parse(read(f.receipt, 'receipt.json')).status, 'undone');
});

test('the move tool has no deleting call (P1d 7 RED 5)', async () => {
  await load();
  const source = readFileSync(TOOL, 'utf8');
  assert.doesNotMatch(
    source,
    /\b(?:rmSync|rmdirSync|unlinkSync|rm|rmdir|unlink)\(/u,
    'P1d 7 RED 5',
  );
});

test('the spec is checked before anything is read: shape, overlap, paths outside the root (P1d 7 regression)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  const bad = (change, pattern) =>
    assert.throws(() => planMove(f.root, { ...f.spec, ...change }), pattern);
  bad({ schema: 'other' }, /schema/u);
  bad({ moves: [] }, /moves/u);
  bad({ moves: [{ from: `../${BOUNDED}`, to: `${NEW_UNIT}/${WORK}` }] }, /repository-relative/u);
  bad({ moves: [{ from: BOUNDED, to: `${BOUNDED}/inside` }] }, /inside its source/u);
  bad(
    {
      moves: [
        { from: BOUNDED, to: `${NEW_UNIT}/${WORK}` },
        { from: `${BOUNDED}/p1`, to: `${NEW_UNIT}/other` },
      ],
    },
    /overlap/u,
  );
  bad({ exclude: [`${PLANS}/elsewhere`] }, /not inside a moved path/u);
  // A missing source is a conflict the dry-run shows, not a usage error.
  assert.deepEqual(
    planMove(f.root, {
      ...f.spec,
      moves: [{ from: `${EVIDENCE}/none`, to: `${PLANS}/none/${WORK}` }],
    }).conflicts,
    [{ from: `${EVIDENCE}/none`, to: `${PLANS}/none/${WORK}`, reason: 'source-missing' }],
  );
});
