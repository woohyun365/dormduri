import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkTrial } from './conditions.mjs';
import { runnerDigest, sha256 } from './files.mjs';
import {
  IMAGE_DIGEST,
  REMOTE,
  createBaseRepository,
  createStage,
  imageLabels,
} from './fixtures/local-backend.mjs';

function setup(t, stageOptions) {
  const root = mkdtempSync(join(tmpdir(), 'eval-conditions-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repository = createBaseRepository(root);
  const stage = createStage(root, repository, stageOptions);
  const check = (specPath = stage.specPaths[0]) =>
    checkTrial({
      specPath,
      conditionsPath: stage.conditionsPath,
      imageDigest: IMAGE_DIGEST,
      inspectImage: () => ({ labels: imageLabels(stage.specs[0]) }),
      runnerDigest: runnerDigest(),
    });
  return { stage, check };
}

test('a trial that keeps the four checks gets the verified contents it will use', (t) => {
  const { stage, check } = setup(t);
  const checked = check();
  assert.equal(checked.ok, true, checked.detail);
  const file = (name) => readFileSync(join(stage.stageDir, name));
  assert.deepEqual(checked.verified.instruction, file('instruction.md'));
  assert.deepEqual(checked.verified.answerTable, JSON.parse(file('answer-table.json')));
  assert.deepEqual(checked.verified.hiddenTest.content, file('hidden-check.mjs'));
  assert.deepEqual(
    checked.verified.trialInputs.map((input) => [input.kind, input.target, input.content]),
    [
      ['apply', null, file('arm.diff')],
      ['copy', 'inputs/subject.txt', file('subject.txt')],
    ],
  );
});

test('a listed spec outside the schema fails check 1', (t) => {
  const { stage, check } = setup(t, {
    variants: [
      (spec) => ({ ...spec, instruction: { ...spec.instruction, path: '../instruction.md' } }),
    ],
  });
  const checked = check();
  assert.equal(checked.ok, false);
  assert.match(checked.detail, /^check 1: spec-1\.json /u);
  assert.equal(stage.specs.length, 1);
});

test('a referenced file the spec does not list as an arm diff input fails check 1', (t) => {
  const { check } = setup(t, {
    variants: [(spec) => ({ ...spec, trialInputs: spec.trialInputs.slice(1) })],
  });
  assert.match(check().detail, /^check 1: spec-1\.json arm diff is not a trial input/u);
});

// The arm diff counts as a trial input only through an `apply` input of the same file and sha256.
const sha256Of = (stageDir, name) => sha256(readFileSync(join(stageDir, name)));
for (const [name, entry] of [
  ['an apply input of another file', () => ({ path: 'subject.txt' })],
  ['an apply input of the arm diff path with another sha256', () => ({ sha: 'subject.txt' })],
  ['a copy input of the arm diff', () => ({ kind: 'copy' })],
])
  test(`${name} does not make the arm diff a trial input (check 1)`, (t) => {
    const root = mkdtempSync(join(tmpdir(), 'eval-conditions-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const repository = createBaseRepository(root);
    const stageDir = join(root, 'stage');
    const { path, sha, kind } = entry();
    const stage = createStage(root, repository, {
      variants: [
        (spec) => ({
          ...spec,
          trialInputs: [
            {
              path: path ?? spec.armDiff.path,
              sha256: sha256Of(stageDir, path ?? sha ?? spec.armDiff.path),
              kind: kind ?? 'apply',
              target: kind === 'copy' ? 'inputs/arm.diff' : null,
            },
          ],
        }),
      ],
    });
    const checked = checkTrial({
      specPath: stage.specPaths[0],
      conditionsPath: stage.conditionsPath,
      imageDigest: IMAGE_DIGEST,
      inspectImage: () => ({ labels: imageLabels(stage.specs[0]) }),
      runnerDigest: runnerDigest(),
    });
    assert.match(checked.detail ?? '', /^check 1: spec-1\.json arm diff is not a trial input/u);
  });

test('a changed arm diff file fails check 4 under its own field', (t) => {
  const { stage, check } = setup(t);
  writeFileSync(join(stage.stageDir, 'arm.diff'), 'changed\n', { flag: 'a' });
  assert.match(check().detail, /^check 4: arm diff arm\.diff differs/u);
});

// Sameness groups by stage: E2 and Codex share the base commit across the stage and the criteria across arms a to c of
// a subject; E3 and E4 share the task fields within a task; other stages do not take those groups.
const OTHER_BASE = 'f'.repeat(40);
for (const { name, stage, variants, refused } of [
  {
    name: 'e2 arms a and b of one subject with other criteria',
    stage: 'e2',
    variants: [
      (spec) => ({ ...spec, arm: 'a', criteria: ['one'] }),
      (spec) => ({ ...spec, arm: 'b', criteria: ['two'] }),
    ],
    refused:
      /^check 1: E2 subject synthetic-total \(a\)-\(c\): spec-2\.json differs from spec-1\.json in criteria/u,
  },
  {
    name: 'codex specs of two tasks on other base commits',
    stage: 'codex',
    variants: [(spec) => spec, (spec) => ({ ...spec, taskId: 'other', baseSha: OTHER_BASE })],
    refused: /^check 1: E2 stage: spec-2\.json differs from spec-1\.json in baseSha/u,
  },
  {
    name: 'e4 arms of one task with other forbidden strings',
    stage: 'e4',
    variants: [(spec) => spec, (spec) => ({ ...spec, arm: 'single', forbiddenStrings: [REMOTE] })],
    refused:
      /^check 1: task synthetic-total: spec-2\.json differs from spec-1\.json in forbiddenStrings/u,
  },
  {
    name: 'e3 specs of two tasks on other base commits',
    stage: 'e3',
    variants: [(spec) => spec, (spec) => ({ ...spec, taskId: 'other', baseSha: OTHER_BASE })],
    refused: null,
  },
  {
    name: 'e2 arms a and workflow of one subject with other criteria',
    stage: 'e2',
    variants: [
      (spec) => ({ ...spec, arm: 'a', criteria: ['one'] }),
      (spec) => ({ ...spec, criteria: ['two'] }),
    ],
    refused: null,
  },
])
  test(`sameness groups: ${name} ${refused ? 'fail' : 'keep'} check 1`, (t) => {
    const { check } = setup(t, { stage, variants });
    const checked = check();
    if (refused) assert.match(checked.detail ?? '', refused);
    else assert.equal(checked.ok, true, checked.detail);
  });

test('an answer table outside its schema fails check 4', (t) => {
  const { stage, check } = setup(t);
  const path = join(stage.stageDir, 'answer-table.json');
  writeFileSync(path, '{"schemaVersion":1,"answers":[{"match":[]}]}\n');
  const checked = check();
  assert.equal(checked.ok, false);
  assert.match(checked.detail, /^check 4: /u);
});
