import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { checkTrial } from './conditions.mjs';
import { runnerDigest } from './files.mjs';
import {
  IMAGE_DIGEST,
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

test('an answer table outside its schema fails check 4', (t) => {
  const { stage, check } = setup(t);
  const path = join(stage.stageDir, 'answer-table.json');
  writeFileSync(path, '{"schemaVersion":1,"answers":[{"match":[]}]}\n');
  const checked = check();
  assert.equal(checked.ok, false);
  assert.match(checked.detail, /^check 4: /u);
});
