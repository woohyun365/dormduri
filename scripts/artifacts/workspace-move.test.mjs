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
  symlinkSync,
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
// Coordination documents may sit anywhere: the spec names them.
const LOCAL = 'coordination';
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
      [
        `${LOCAL}/handoff/note.md`,
        `${LOCAL}/handoff/note.md`,
        1,
        `../../${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        `../../${NEW_UNIT}/${PLAN_FILE}`,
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
      `${PLANS}/README.md`,
      `${NEW_UNIT}/${PLAN_FILE}`,
      `${PLANS}/umbrella-one/${PLAN_FILE}`,
      `${LOCAL}/handoff/note.md`,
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
    exclude: [],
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
      exclude: [],
      moves: [{ from: `${EVIDENCE}/none`, to: `${PLANS}/none/${WORK}` }],
    }).conflicts,
    [{ from: `${EVIDENCE}/none`, to: `${PLANS}/none/${WORK}`, reason: 'source-missing' }],
  );
});

// A native task record in the shape the registry writes, open unless completed.
function nativeTask(
  root,
  registry,
  { id = randomUUID(), readScope = [], prompt = 'Read.', taskRoot = root } = {},
) {
  write(
    root,
    `${registry}/${id}/task.json`,
    JSON.stringify({
      record: {
        version: 1,
        taskId: id,
        root: taskRoot,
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
  write(root, `${registry}/${id}/launch.json`, '{}');
  return id;
}

test('a runtime directory the bundle moves is held by every open task or packet in it, at its place before the runtime move too (P1d 7 regression)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const tools = workspaceRoot('tools').path;
  const registry = `${tools}/claude-native`;
  const packets = `${tools}/claude-review-packets`;
  const options = (spec) => ({
    approval: f.approval,
    digest: planMove(f.root, spec).digest,
    receipt: f.receipt,
  });
  const only = (from, to) => ({ ...f.spec, moves: [{ from, to }], exclude: [] });
  const runtime = only(registry, `${STATE}/claude-native`);
  // An open task that reads nothing the bundle names still holds the registry it is in.
  const open = nativeTask(f.root, registry);
  assert.equal(planMove(f.root, runtime).moves[0].kind, 'model');
  assert.throws(
    () => applyMove(f.root, runtime, options(runtime)),
    new RegExp(`open native task ${open} in ${registry} holds`, 'u'),
  );
  write(f.root, `${registry}/${open}/completion.json`, '{}');
  // A task record that cannot be read holds every path; a task of another checkout holds none.
  const broken = randomUUID();
  write(f.root, `${registry}/${broken}/task.json`, '{');
  nativeTask(f.root, registry, { readScope: [BOUNDED], taskRoot: '/elsewhere' });
  const evidence = only(BOUNDED, `${NEW_UNIT}/${WORK}`);
  assert.throws(
    () => applyMove(f.root, evidence, options(evidence)),
    new RegExp(`open native task ${broken} in ${registry} holds`, 'u'),
  );
  // A readable record of a released task holds nothing.
  nativeTask(f.root, registry, { id: broken });
  write(f.root, `${registry}/${broken}/observation-error.json`, '{}');
  // An open packet at the place before the runtime move holds the packet directory a bundle moves.
  const reviewId = 'b0000002-00000002';
  write(
    f.root,
    `${packets}/${reviewId}.inputs.json`,
    JSON.stringify({ reviewId, files: { 'docs/x.md': 'sha256:1' } }),
  );
  write(f.root, `${packets}/${reviewId}.open.json`, '{}');
  nativeTask(f.root, registry, {
    prompt: `KNU_REVIEW_PACKET_FILE:${packets}/${reviewId}.json sha256:${'0'.repeat(64)}\n`,
  });
  const packetMove = only(packets, `${STATE}/claude-review-packets`);
  assert.throws(
    () => applyMove(f.root, packetMove, options(packetMove)),
    new RegExp(`open review packet ${reviewId} in ${packets} holds its inputs`, 'u'),
  );
  // A packet that binds no moved path does not hold a bundle elsewhere.
  assert.equal(applyMove(f.root, evidence, options(evidence)).status, 'applied');
});

test('apply refuses a receipt inside a moved path or one that exists; revert refuses a changed document, an undone or unreadable receipt (P1d 7 regression)', async (t) => {
  const { applyMove, planMove, revertMove } = await load();
  const f = fixture(t);
  const { digest } = planMove(f.root, f.spec);
  const options = { approval: f.approval, digest, receipt: f.receipt };
  assert.throws(
    () => applyMove(f.root, f.spec, { ...options, receipt: resolve(f.root, BOUNDED, 'receipt') }),
    /lies inside a moved path/u,
  );
  mkdirSync(resolve(f.outside, 'taken'));
  assert.throws(
    () => applyMove(f.root, f.spec, { ...options, receipt: resolve(f.outside, 'taken') }),
    /exists; give a new directory/u,
  );
  assert.ok(existsSync(resolve(f.root, BOUNDED)));
  assert.throws(
    () => revertMove(f.root, { receipt: resolve(f.outside, 'taken') }),
    /no readable receipt\.json/u,
  );
  write(
    f.outside,
    'undone/receipt.json',
    JSON.stringify({ schema: 'workspace-move-receipt/v1', root: f.root, status: 'undone' }),
  );
  assert.throws(
    () => revertMove(f.root, { receipt: resolve(f.outside, 'undone') }),
    /is undone, not applied/u,
  );
  assert.throws(
    () => revertMove(resolve(f.outside), { receipt: resolve(f.outside, 'undone') }),
    /is not a workspace-move-receipt\/v1 receipt of/u,
  );
  assert.equal(applyMove(f.root, f.spec, options).status, 'applied');
  const readme = read(f.root, `${PLANS}/README.md`);
  write(f.root, `${PLANS}/README.md`, `${readme}edited\n`);
  assert.throws(() => revertMove(f.root, { receipt: f.receipt }), /changed after the apply/u);
  write(f.root, `${PLANS}/README.md`, readme);
  // A renamed target that is gone cannot run backwards.
  const moved = `${PLANS}/umbrella-one/${WORK}/2026-12-06`;
  const aside = `${PLANS}/umbrella-one/aside`;
  spawnSync('mv', [resolve(f.root, moved), resolve(f.root, aside)]);
  assert.throws(() => revertMove(f.root, { receipt: f.receipt }), /cannot run backwards/u);
  spawnSync('mv', [resolve(f.root, aside), resolve(f.root, moved)]);
  assert.equal(revertMove(f.root, { receipt: f.receipt }).status, 'reverted');
});

test('the dry-run rewrites reference definitions, escapes and directory links, leaves code and URLs, and shows target and plan-file shapes (P1d 7 regression)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  write(
    f.root,
    `${PLANS}/umbrella-one-plan.md`,
    plan(
      'umbrella-one',
      [
        `[def]: ../${BOUNDED}/p1/result.md`,
        `[escaped](../${BOUNDED}/p1/re%73ult.md) [directory](../${BOUNDED}/p1/)`,
        '```',
        `[fenced](../${BOUNDED}/p1/result.md)`,
        '```',
        `[web](https://example.com/${BOUNDED}) [here](#work) ![image](../${BOUNDED}/p1/run.log)`,
        `[outside](../../outside.md)`,
        '',
      ].join('\n'),
    ),
  );
  const spec = { ...f.spec, moves: [{ from: BOUNDED, to: `${NEW_UNIT}/${WORK}` }], exclude: [] };
  assert.deepEqual(
    planMove(f.root, spec).rewrites.map(({ file, line, from, to }) => [file, line, from, to]),
    [
      [
        `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        8,
        `../../../${BOUNDED}/p1/result.md`,
        `../../umbrella-one/bounded-one/${WORK}/p1/result.md`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        8,
        `../${BOUNDED}/p1/result.md`,
        `umbrella-one/bounded-one/${WORK}/p1/result.md`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        9,
        `../${BOUNDED}/p1/re%73ult.md`,
        `umbrella-one/bounded-one/${WORK}/p1/result.md`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        9,
        `../${BOUNDED}/p1/`,
        `umbrella-one/bounded-one/${WORK}/p1/`,
      ],
      [
        `${PLANS}/umbrella-one-plan.md`,
        13,
        `../${BOUNDED}/p1/run.log`,
        `umbrella-one/bounded-one/${WORK}/p1/run.log`,
      ],
    ],
  );
  // A plan file moved into a work directory is no plan file; a file in place of a target's parent is a conflict.
  write(f.root, `${PLANS}/blocked`, 'a file\n');
  const shapes = planMove(f.root, {
    ...spec,
    moves: [
      {
        from: `${PLANS}/supporting/umbrella-one/bounded-one-plan.md`,
        to: `${PLANS}/umbrella-one/${WORK}/${PLAN_FILE}`,
      },
      { from: BOUNDED, to: `${PLANS}/blocked/${WORK}` },
    ],
  });
  assert.deepEqual(
    shapes.moves.map(({ kind }) => kind),
    ['off-model', 'off-model'],
  );
  assert.deepEqual(shapes.conflicts, [
    { from: BOUNDED, to: `${PLANS}/blocked/${WORK}`, reason: 'target-parent' },
  ]);
  assert.throws(
    () => planMove(f.root, { ...spec, documents: [`${LOCAL}/none.md`] }),
    /document .* is not a file/u,
  );
  assert.throws(
    () => planMove(f.root, { ...spec, scan: [`${LOCAL}/none`] }),
    /scan path .* does not exist/u,
  );
  assert.throws(() => planMove(f.root, { ...spec, extra: true }), /unknown field extra/u);
  assert.throws(() => planMove(f.root, { ...spec, bundle: '' }), /bundle/u);
  assert.deepEqual(planMove(f.root, { ...spec, exclude: [BOUNDED] }).moves[0].renames, []);
});

test('the command line applies and reverts with a receipt and refuses usage errors with exit 2 (P1d 7 regression)', async (t) => {
  await load();
  const f = fixture(t);
  const plan = cli('plan', '--spec', f.specPath, '--root', f.root);
  const { digest } = JSON.parse(plan.stdout);
  const refused = cli(
    'apply',
    '--spec',
    f.specPath,
    '--root',
    f.root,
    '--approval',
    f.approval,
    '--digest',
    '0'.repeat(64),
    '--receipt',
    f.receipt,
  );
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /workspace-move refused: digest/u);
  const applied = cli(
    '--',
    'apply',
    '--spec',
    f.specPath,
    '--root',
    f.root,
    '--approval',
    f.approval,
    '--digest',
    digest,
    '--receipt',
    f.receipt,
  );
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(applied.stdout).status, 'applied');
  const reverted = cli('revert', '--receipt', f.receipt, '--root', f.root);
  assert.equal(reverted.status, 0, reverted.stderr);
  assert.equal(JSON.parse(reverted.stdout).status, 'reverted');
  for (const [args, pattern] of [
    [[], /give a command/u],
    [['plan'], /plan needs --spec/u],
    [['plan', '--spec', f.specPath, '--approval', f.approval], /approval/u],
    [['plan', '--spec', f.specPath, '--format', 'xml'], /--format is json or tsv/u],
    [['plan', '--spec', resolve(f.outside, 'none.json')], /is not a readable JSON file/u],
    [['apply', '--spec', f.specPath], /apply needs --approval/u],
  ]) {
    const run = cli(...args);
    assert.equal(run.status, 2, `${args.join(' ')}: ${run.stderr}`);
    assert.match(run.stderr, pattern);
    assert.match(run.stderr, /usage: workspace-move plan/u);
  }
});

// Move tool follow-up 1: a scan entry that is a file is read for links only when it is Markdown, like the files below a
// scanned directory.
test('a scanned file is read for links only when it is Markdown (move follow-up 1)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  const link = (up) => `[result](${'../'.repeat(up)}${BOUNDED}/p1/result.md)\n`;
  const clean = planMove(f.root, f.spec);
  // A log file below the scanned directory is not read.
  write(f.root, `${LOCAL}/done/run.log`, link(2));
  const base = planMove(f.root, f.spec);
  assert.equal(
    base.documents.scanned,
    clean.documents.scanned,
    'move follow-up 1: below a directory',
  );
  assert.equal(base.summary.incomingLinks, clean.summary.incomingLinks);
  // The scanned Markdown file has one link and the scanned log file two, so reading the wrong one shows.
  write(f.root, `${LOCAL}/extra.md`, link(1));
  write(f.root, `${LOCAL}/run.log`, link(1).repeat(2));
  const scanned = planMove(f.root, {
    ...f.spec,
    scan: [...f.spec.scan, `${LOCAL}/extra.md`, `${LOCAL}/run.log`],
  });
  // The Markdown file adds one scanned document and its link; the log file adds neither.
  assert.equal(scanned.documents.scanned, base.documents.scanned + 1, 'move follow-up 1');
  assert.equal(
    scanned.moves[2].incomingLinks,
    base.moves[2].incomingLinks + 1,
    'move follow-up 1: links',
  );
  assert.equal(scanned.summary.incomingLinks, base.summary.incomingLinks + 1);
});

// Move tool follow-up 2: the TSV view of a dry-run with conflicts has one conflict row per conflict, after the renames.
test('the TSV dry-run lists each conflict as a row with its source, target and reason (move follow-up 2)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  write(f.root, `${NEW_UNIT}/${PLAN_FILE}`, 'taken\n');
  write(f.root, `${PLANS}/blocked`, 'a file\n');
  const spec = {
    ...f.spec,
    moves: [
      ...f.spec.moves.slice(0, 2),
      { from: BOUNDED, to: `${PLANS}/blocked/${WORK}` },
      { from: `${EVIDENCE}/none`, to: `${PLANS}/none/${WORK}` },
    ],
    exclude: [],
  };
  write(f.outside, 'conflicts.json', JSON.stringify(spec));
  const run = cli(
    'plan',
    '--spec',
    resolve(f.outside, 'conflicts.json'),
    '--root',
    f.root,
    '--format',
    'tsv',
  );
  assert.equal(run.status, 0, run.stderr);
  const rows = run.stdout.trimEnd().split('\n');
  const conflicts = [
    [f.spec.moves[0].from, `${NEW_UNIT}/${PLAN_FILE}`, 'target-exists'],
    [BOUNDED, `${PLANS}/blocked/${WORK}`, 'target-parent'],
    [`${EVIDENCE}/none`, `${PLANS}/none/${WORK}`, 'source-missing'],
  ];
  assert.deepEqual(
    rows.filter((row) => row.startsWith('conflict\t')),
    conflicts.map((row) => ['conflict', ...row].join('\t')),
    'move follow-up 2',
  );
  // The same conflicts as the JSON dry-run, and the rows sit between the renames and the off-model rows.
  assert.deepEqual(
    planMove(f.root, spec).conflicts.map(({ from, to, reason }) => [from, to, reason]),
    conflicts,
  );
  const kinds = rows.map((row) => row.split('\t')[0]);
  assert.deepEqual(
    [...new Set(kinds)],
    ['digest', 'move', 'rename', 'conflict', 'off-model', 'rewrite'],
  );
});

// Move tool follow-up 3: only a file standing in place of a parent directory (ENOTDIR) reads as no entry; any other
// error of the path check stops the dry-run instead of reading as a missing source.
test('a path check error other than ENOTDIR stops the dry-run; a file in place of a parent is a missing source (move follow-up 3)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  const only = (from) => ({
    ...f.spec,
    moves: [{ from, to: `${NEW_UNIT}/${WORK}` }],
    exclude: [],
  });
  // A symlink loop on the path (ELOOP) and a name longer than the file system takes (ENAMETOOLONG): neither depends on
  // the user's permissions.
  symlinkSync('loop', resolve(f.root, 'loop'));
  for (const [from, code] of [
    ['loop/inner', 'ELOOP'],
    [`${EVIDENCE}/${'x'.repeat(300)}`, 'ENAMETOOLONG'],
  ])
    assert.throws(() => planMove(f.root, only(from)), { code }, `move follow-up 3: ${code}`);
  write(f.root, `${PLANS}/blocked`, 'a file\n');
  assert.deepEqual(planMove(f.root, only(`${PLANS}/blocked/inner`)).conflicts, [
    { from: `${PLANS}/blocked/inner`, to: `${NEW_UNIT}/${WORK}`, reason: 'source-missing' },
  ]);
});

// P1d mutation sweep: a spec path is a plain repository-relative path, checked before anything is read.
test('a spec path of another type, with a NUL or a backslash, or with an empty or dot segment is a usage error (P1d sweep)', async (t) => {
  const { planMove } = await load();
  const f = fixture(t);
  for (const from of [
    42,
    '',
    `${BOUNDED}\0x`,
    `${EVIDENCE}\\umbrella-one`,
    `${EVIDENCE}//umbrella-one`,
    `./${BOUNDED}`,
    `${EVIDENCE}/./umbrella-one`,
  ])
    assert.throws(
      () =>
        planMove(f.root, {
          ...f.spec,
          exclude: [],
          moves: [{ from, to: `${NEW_UNIT}/${WORK}` }],
        }),
      /is not a repository-relative path/u,
      JSON.stringify(from),
    );
});

// P1d mutation sweep: apply and revert name what they miss before they read or change anything.
test('apply and revert name a missing or empty approval, digest or receipt as a usage error (P1d sweep)', async (t) => {
  const { applyMove, planMove, revertMove } = await load();
  const f = fixture(t);
  const { digest } = planMove(f.root, f.spec);
  const options = { approval: f.approval, digest, receipt: f.receipt };
  for (const name of ['approval', 'digest', 'receipt'])
    for (const value of [undefined, ''])
      assert.throws(
        () => applyMove(f.root, f.spec, { ...options, [name]: value }),
        new RegExp(`apply needs --${name}`, 'u'),
        `${name} ${JSON.stringify(value)}`,
      );
  for (const receipt of [undefined, ''])
    assert.throws(() => revertMove(f.root, { receipt }), /revert needs --receipt/u);
  assert.ok(existsSync(resolve(f.root, BOUNDED)));
  assert.ok(!existsSync(f.receipt));
});

// P1d mutation sweep: the window conditions of a moved path.
test('a released task holds nothing; a parent scope, an unreadable reviewer task and a moved part of the packet directory hold the window (P1d sweep)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const registry = `${STATE}/claude-native`;
  const packets = `${STATE}/claude-review-packets`;
  const options = (spec) => ({
    approval: f.approval,
    digest: planMove(f.root, spec).digest,
    receipt: f.receipt,
  });
  const evidence = {
    ...f.spec,
    moves: [{ from: BOUNDED, to: `${NEW_UNIT}/${WORK}` }],
    exclude: [],
  };
  // A task released by its completion or by an observation error does not hold a path it reads.
  const completed = nativeTask(f.root, registry, { readScope: [BOUNDED] });
  write(f.root, `${registry}/${completed}/completion.json`, '{}');
  const released = nativeTask(f.root, registry, { readScope: [BOUNDED] });
  write(f.root, `${registry}/${released}/observation-error.json`, '{}');
  // An open task whose scope is a parent of a moved path holds it.
  const parent = nativeTask(f.root, registry, { readScope: [`${EVIDENCE}/umbrella-one`] });
  assert.throws(
    () => applyMove(f.root, evidence, options(evidence)),
    new RegExp(`open native task ${parent} in ${registry} holds`, 'u'),
  );
  write(f.root, `${registry}/${parent}/completion.json`, '{}');
  // A record that cannot be read is one unreadable reviewer task, even beside a completion marker.
  const unreadable = randomUUID();
  write(f.root, `${registry}/${unreadable}/task.json`, '{');
  write(f.root, `${registry}/${unreadable}/completion.json`, '{}');
  assert.throws(
    () => applyMove(f.root, evidence, options(evidence)),
    new RegExp(`1 unreadable reviewer task in ${registry}`, 'u'),
  );
  nativeTask(f.root, registry, { id: unreadable });
  // An open packet holds a bundle that moves part of its packet directory, beside another move.
  const reviewId = 'b0000003-00000003';
  write(
    f.root,
    `${packets}/${reviewId}.inputs.json`,
    JSON.stringify({ reviewId, files: { 'docs/x.md': 'sha256:1' } }),
  );
  write(f.root, `${packets}/${reviewId}.open.json`, '{}');
  nativeTask(f.root, registry, {
    prompt: `KNU_REVIEW_PACKET_FILE:${packets}/${reviewId}.json sha256:${'0'.repeat(64)}\n`,
  });
  write(f.root, `${packets}/archive/old.json`, '{}');
  const partial = {
    ...evidence,
    moves: [...evidence.moves, { from: `${packets}/archive`, to: `${STATE}/packet-archive` }],
  };
  assert.throws(
    () => applyMove(f.root, partial, options(partial)),
    new RegExp(`open review packet ${reviewId} in ${packets} holds its inputs`, 'u'),
  );
  // The released tasks and the packet bound elsewhere hold nothing for the evidence move alone.
  assert.equal(applyMove(f.root, evidence, options(evidence)).status, 'applied');
});

// Move tool follow-up 4: revert moves the renamed paths back, so it measures the window apply measures on them first.
test('revert refuses while an open packet or native task holds a path it moves back, or the runtime directory it moves back (move follow-up 4)', async (t) => {
  const { applyMove, planMove, revertMove } = await load();
  const apply = (f, spec) =>
    applyMove(f.root, spec, {
      approval: f.approval,
      digest: planMove(f.root, spec).digest,
      receipt: f.receipt,
    });
  const registry = `${STATE}/claude-native`;
  const packets = `${STATE}/claude-review-packets`;
  const f = fixture(t);
  const moved = `${NEW_UNIT}/${WORK}`;
  const evidence = { ...f.spec, moves: [{ from: BOUNDED, to: moved }], exclude: [] };
  assert.equal(apply(f, evidence).status, 'applied');
  const kept = (label) => {
    assert.ok(existsSync(resolve(f.root, moved)), label);
    assert.ok(!existsSync(resolve(f.root, BOUNDED)), label);
    assert.ok(!existsSync(resolve(f.receipt, 'revert.json')), label);
  };
  // A review opened after the apply on the moved evidence at its new place.
  const reviewId = 'b0000004-00000004';
  write(
    f.root,
    `${packets}/${reviewId}.inputs.json`,
    JSON.stringify({ reviewId, files: { [`${moved}/p1/result.md`]: 'sha256:1' } }),
  );
  write(f.root, `${packets}/${reviewId}.open.json`, '{}');
  const reviewer = nativeTask(f.root, registry, {
    prompt: `KNU_REVIEW_PACKET_FILE:${packets}/${reviewId}.json sha256:${'0'.repeat(64)}\n`,
  });
  assert.throws(
    () => revertMove(f.root, { receipt: f.receipt }),
    new RegExp(`open review packet ${reviewId} in ${packets} holds ${moved}`, 'u'),
    'move follow-up 4: packet',
  );
  kept('packet');
  write(f.root, `${registry}/${reviewer}/completion.json`, '{}');
  write(f.root, `${packets}/${reviewId}.settled.json`, JSON.stringify({ taskId: reviewer }));
  // A native task opened after the apply that reads the new place.
  const reader = nativeTask(f.root, registry, { readScope: [moved] });
  assert.throws(
    () => revertMove(f.root, { receipt: f.receipt }),
    new RegExp(`open native task ${reader} in ${registry} holds`, 'u'),
    'move follow-up 4: task',
  );
  kept('task');
  write(f.root, `${registry}/${reader}/completion.json`, '{}');
  assert.equal(revertMove(f.root, { receipt: f.receipt }).status, 'reverted');

  // A runtime bundle: moving the registry back would hide every task opened in it since the apply.
  const g = fixture(t);
  const tools = workspaceRoot('tools').path;
  write(
    g.root,
    `${tools}/claude-native/${nativeTask(g.root, `${tools}/claude-native`)}/completion.json`,
    '{}',
  );
  const runtime = {
    ...g.spec,
    moves: [{ from: `${tools}/claude-native`, to: registry }],
    exclude: [],
  };
  assert.equal(apply(g, runtime).status, 'applied');
  const opened = nativeTask(g.root, registry);
  assert.throws(
    () => revertMove(g.root, { receipt: g.receipt }),
    new RegExp(`open native task ${opened} in ${registry} holds`, 'u'),
    'move follow-up 4: runtime directory',
  );
  assert.ok(existsSync(resolve(g.root, registry)));
  write(g.root, `${registry}/${opened}/completion.json`, '{}');
  assert.equal(revertMove(g.root, { receipt: g.receipt }).status, 'reverted');
  assert.ok(existsSync(resolve(g.root, `${tools}/claude-native/${opened}/task.json`)));
});

// Move tool follow-up 5: the review input digests are the layer behind the window. Once the review's reviewer is
// released the window lets a bundle move the files the review bound; the same judgment a later settlement
// (`review-input-changed`) and a registration again (`review-input-stale`) run then refuses the review, and after the
// revert the bound bytes are back.
test('a review whose bound inputs a bundle moved is refused by its input digests, and clean again after the revert (move follow-up 5)', async (t) => {
  const { applyMove, planMove, revertMove } = await load();
  const {
    REVIEW_INPUTS_LINE,
    claudeReviewInputErrors,
    claudeReviewInputs,
    claudeReviewInputsDirectory,
  } = await import(resolve(import.meta.dirname, '../agents/claude/native-session.mjs'));
  const f = fixture(t);
  // A review with the plans root as read path binds the ignored plan files below it by their digests.
  const readScope = [PLANS];
  const files = claudeReviewInputs(f.root, readScope);
  const [bounded, umbrella] = f.spec.moves.map(({ from }) => from);
  for (const path of [bounded, umbrella, `${PLANS}/README.md`])
    assert.ok(Object.hasOwn(files, path), path);
  const packets = claudeReviewInputsDirectory(f.root);
  const reviewId = 'b0000005-00000005';
  const manifest = `${packets}/${reviewId}.inputs.json`;
  const bytes = `${JSON.stringify({ schema: 'claude-review-inputs/v2', reviewId, files })}\n`;
  write(f.root, manifest, bytes);
  write(f.root, `${packets}/${reviewId}.open.json`, '{}');
  const digest = createHash('sha256').update(bytes).digest('hex');
  const prompt = `Review.\n${REVIEW_INPUTS_LINE}${manifest} sha256:${digest}`;
  const judged = () => claudeReviewInputErrors(f.root, prompt, readScope);
  assert.deepEqual(judged(), [], 'the review binds its inputs as they are');
  const registry = `${STATE}/claude-native`;
  const reviewer = nativeTask(f.root, registry, {
    readScope,
    prompt: `KNU_REVIEW_PACKET_FILE:${packets}/${reviewId}.json sha256:${'0'.repeat(64)}\n${prompt}`,
  });
  const options = {
    approval: f.approval,
    digest: planMove(f.root, f.spec).digest,
    receipt: f.receipt,
  };
  // While the reviewer is open the window holds the bundle.
  assert.throws(
    () => applyMove(f.root, f.spec, options),
    new RegExp(`open review packet ${reviewId} in ${packets} holds`, 'u'),
  );
  // Released, it holds nothing; the bundle moves the bound plan files and rewrites the plans README.
  write(f.root, `${registry}/${reviewer}/observation-error.json`, '{}');
  assert.equal(applyMove(f.root, f.spec, options).status, 'applied');
  const stale = judged();
  for (const path of [
    bounded,
    umbrella,
    `${NEW_UNIT}/${PLAN_FILE}`,
    `${PLANS}/umbrella-one/${PLAN_FILE}`,
    `${PLANS}/README.md`,
  ])
    assert.ok(
      stale.includes(`review-input-changed:${path}`),
      `move follow-up 5: ${path} in ${JSON.stringify(stale)}`,
    );
  assert.ok(
    stale.every((issue) => issue.startsWith('review-input-changed:')),
    JSON.stringify(stale),
  );
  assert.equal(revertMove(f.root, { receipt: f.receipt }).status, 'reverted');
  assert.deepEqual(judged(), [], 'move follow-up 5: the revert gives the bound bytes back');
});

// Move tool follow-up 6 (#1172): a registry holds task directories, named by task id, beside records that are not tasks
// (the hook's pending stop records and recovery markers). Those hold no window and move with their registry.
test('registry entries that are not task directories hold no window and move with their registry; a task directory without a record still holds (move follow-up 6)', async (t) => {
  const { applyMove, planMove } = await load();
  const tools = workspaceRoot('tools').path;
  const registry = `${STATE}/claude-native`;
  const nonTasks = (root, place) => {
    const session = randomUUID();
    write(root, `${place}/pending-stops/${session}-a1.json`, '{}');
    write(root, `${place}/recovery/${session}/${'0'.repeat(64)}.json`, '{}');
    return [`pending-stops/${session}-a1.json`, `recovery/${session}/${'0'.repeat(64)}.json`];
  };
  const run = (f, spec, receipt = f.receipt) =>
    applyMove(f.root, spec, {
      approval: f.approval,
      digest: planMove(f.root, spec).digest,
      receipt,
    });
  const only = (f, from, to) => ({ ...f.spec, moves: [{ from, to }], exclude: [] });
  // A bundle elsewhere, with records that are not tasks at the registry's current place and its place before the runtime
  // move.
  const f = fixture(t);
  nonTasks(f.root, registry);
  nonTasks(f.root, `${tools}/claude-native`);
  assert.equal(
    run(f, only(f, BOUNDED, `${NEW_UNIT}/${WORK}`)).status,
    'applied',
    'move follow-up 6: a bundle elsewhere',
  );
  // A runtime bundle that moves the registry: they move with it.
  const g = fixture(t);
  write(
    g.root,
    `${tools}/claude-native/${nativeTask(g.root, `${tools}/claude-native`)}/completion.json`,
    '{}',
  );
  const records = nonTasks(g.root, `${tools}/claude-native`);
  assert.equal(
    run(g, only(g, `${tools}/claude-native`, registry)).status,
    'applied',
    'move follow-up 6: the registry itself',
  );
  for (const record of records)
    assert.ok(existsSync(resolve(g.root, `${registry}/${record}`)), record);
  // A directory named by a task id is a task even without its record: it holds every path.
  const unrecorded = randomUUID();
  mkdirSync(resolve(f.root, `${registry}/${unrecorded}`));
  assert.throws(
    () =>
      run(
        f,
        only(
          f,
          `${EVIDENCE}/umbrella-one/bounded-two`,
          `${PLANS}/umbrella-one/bounded-two/${WORK}`,
        ),
        resolve(f.outside, 'second'),
      ),
    new RegExp(`open native task ${unrecorded} in ${registry} holds`, 'u'),
  );
});

test('the move tool names a task directory by the task id shape of the native registry (move follow-up 6)', async () => {
  const { TASK_ID } = await load();
  const owner = readFileSync(resolve(repoRoot, 'scripts/agents/claude/native-session.mjs'), 'utf8');
  const registryShape = /^const uuid = (\/.+\/u);$/mu.exec(owner)?.[1];
  assert.ok(registryShape, 'the native registry declares its task id shape');
  assert.equal(String(TASK_ID), registryShape, 'move follow-up 6: the same shape');
  assert.ok(TASK_ID.test(randomUUID()));
  for (const name of ['pending-stops', 'recovery']) assert.ok(!TASK_ID.test(name), name);
});

// P1d mutation sweep: the file system check reads the nearest existing directory on the target's path.
test('a target whose nearest existing directory is a first-level root on another file system is refused (P1d sweep)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const evidence = {
    ...f.spec,
    moves: [{ from: BOUNDED, to: `${NEW_UNIT}/${WORK}` }],
    exclude: [],
  };
  const { digest } = planMove(f.root, evidence);
  assert.ok(!existsSync(resolve(f.root, `${PLANS}/umbrella-one`)));
  assert.throws(
    () =>
      applyMove(f.root, evidence, {
        approval: f.approval,
        digest,
        receipt: f.receipt,
        device: (path) => (path === resolve(f.root, PLANS) ? 2 : 1),
      }),
    /crosses to another file system/u,
  );
  assert.ok(existsSync(resolve(f.root, BOUNDED)));
});

// P1d mutation sweep: the receipt's new findings and new guard issues.
test('new findings count each occurrence, an unavailable one in a rewritten document is only listed, and only guard issues the move makes are new (P1d sweep)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const two = `${EVIDENCE}/umbrella-one/bounded-two`;
  const renamed = `umbrella-one/renamed-two/${WORK}`;
  // Line 8 names the same missing evidence twice. Line 10 names the place it moves to, missing before and after, and
  // the old place, which the rewrite turns into the same link.
  write(
    f.root,
    `${PLANS}/umbrella-one-plan.md`,
    plan(
      'umbrella-one',
      `[a](../${two}/gone.md) [b](../${two}/gone.md)\n\n[c](${renamed}/gone.md) [d](../${two}/gone.md)\n`,
    ),
  );
  // A guard issue that is there before the move.
  write(f.root, `${PLANS}/stray.txt`, 'stray\n');
  const spec = { ...f.spec, moves: [{ from: two, to: `${PLANS}/${renamed}` }], exclude: [] };
  const { digest } = planMove(f.root, spec);
  const result = applyMove(f.root, spec, { approval: f.approval, digest, receipt: f.receipt });
  assert.equal(result.status, 'applied');
  assert.match(
    read(f.root, `${PLANS}/umbrella-one-plan.md`),
    new RegExp(`\\[d\\]\\(${renamed}/gone\\.md\\)`, 'u'),
  );
  const receipt = JSON.parse(read(f.receipt, 'receipt.json'));
  assert.deepEqual(receipt.references.rewritten, []);
  assert.deepEqual(
    receipt.references.other
      .filter(({ file }) => file === `${PLANS}/umbrella-one-plan.md`)
      .map(({ line, finding }) => [line, finding]),
    [
      [8, 'unavailable'],
      [8, 'unavailable'],
      [10, 'unavailable'],
    ],
    JSON.stringify(receipt.references.other),
  );
  assert.ok(receipt.guard.before > 0, JSON.stringify(receipt.guard));
  // The unit directory the move makes is new; the stray file was there before.
  assert.deepEqual(
    receipt.guard.new.map(({ kind, path }) => [kind, path]),
    [['undeclared-plan-id', `${PLANS}/umbrella-one/renamed-two`]],
  );
  assert.equal(result.guard.new, 1);
});

// P1d decision table: an error during the renames undoes the renames before it and the receipt records the failure.
test('a rename that fails during apply undoes the renames before it and the receipt records the failure (P1d sweep)', async (t) => {
  const { applyMove, planMove } = await load();
  const f = fixture(t);
  const two = {
    from: `${EVIDENCE}/umbrella-one/bounded-two`,
    to: `${PLANS}/umbrella-one/renamed-two/${WORK}`,
  };
  const spec = {
    ...f.spec,
    moves: [{ from: BOUNDED, to: `${NEW_UNIT}/${WORK}` }, two],
    exclude: [],
  };
  const before = tree(f.root);
  const { digest } = planMove(f.root, spec);
  // The file system check runs for every rename before the first one: at the second source a file takes its target.
  const seen = new Set();
  let taken;
  const device = (path) => {
    const move = spec.moves.find(({ from }) => resolve(f.root, from) === path);
    if (move && !seen.has(move.from)) {
      seen.add(move.from);
      if (seen.size === 2) {
        taken = move.to;
        write(f.root, taken, 'taken after the check\n');
      }
    }
    return 1;
  };
  assert.throws(
    () => applyMove(f.root, spec, { approval: f.approval, digest, receipt: f.receipt, device }),
    { code: 'ENOTDIR' },
  );
  const receipt = JSON.parse(read(f.receipt, 'receipt.json'));
  assert.equal(receipt.status, 'undone');
  assert.match(receipt.failure, /ENOTDIR/u);
  // One rename ran before the failure, and it is the one that ran backwards.
  assert.equal(receipt.renames.length, 1);
  const after = tree(f.root).files;
  assert.ok(taken && after[taken]);
  delete after[taken];
  assert.deepEqual(after, before.files, 'the rename before the failure runs backwards');
});
