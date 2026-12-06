// `run` checks 1 to 4 of the eval runner (OSS-EVAL plan 3.1, execution conditions), before any trial work. A trial
// that fails one is invalid(condition-drift): compose does not start and the executor is not called. A trial that
// passes gets the verified contents of its content-address fields, and the runner uses only those bytes afterwards
// (Owner 10), so a file changed after the check cannot reach the container, the executor or the judgment.
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { LABELS } from './constants.mjs';
import { canonicalJson, checkJson, sha256 } from './files.mjs';

const STAGE_ROW = ['buildInput', 'platform', 'resources', 'parent'];
const TASK_GROUP = [
  'baseSha',
  'answerTable',
  'forbiddenStrings',
  'hiddenTest',
  'scopeProjects',
  'instruction',
];
const E2_CRITERIA_ARMS = ['a', 'b', 'c'];

class Drift extends Error {
  constructor(check, detail) {
    super(`check ${check}: ${detail}`);
    this.check = check;
  }
}

const same = (left, right) => canonicalJson(left) === canonicalJson(right);

function readSpec(path, name) {
  let bytes;
  let spec;
  try {
    bytes = readFileSync(path);
    spec = JSON.parse(bytes.toString('utf8'));
  } catch (error) {
    return { bytes, error: `${name} is not readable JSON (${error.code ?? error.name})` };
  }
  const errors = checkJson('spec', spec);
  if (errors.length) return { bytes, spec, error: `${name} ${errors[0]}` };
  if (
    spec.armDiff &&
    !spec.trialInputs.some(
      (input) =>
        input.kind === 'apply' &&
        input.path === spec.armDiff.path &&
        input.sha256 === spec.armDiff.sha256,
    )
  )
    return { bytes, spec, error: `${name} arm diff is not a trial input` };
  return { bytes, spec };
}

// Sameness groups (plan 3.1): within each scope the specs agree on the listed fields.
function samenessViolation(stage, entries) {
  const groups = new Map();
  const add = (key, fields, entry) => {
    if (!groups.has(key)) groups.set(key, { fields, entries: [] });
    groups.get(key).entries.push(entry);
  };
  for (const entry of entries) {
    const { spec } = entry;
    const rest = Object.keys(spec).filter((field) => field !== 'repetition');
    add(`(task, arm) ${spec.taskId} ${spec.arm}`, rest, entry);
    if (stage === 'e2' || stage === 'codex') {
      add('E2 stage', ['baseSha'], entry);
      if (E2_CRITERIA_ARMS.includes(spec.arm))
        add(`E2 subject ${spec.taskId} (a)-(c)`, ['criteria'], entry);
    }
    if (stage === 'e3' || stage === 'e4') add(`task ${spec.taskId}`, TASK_GROUP, entry);
  }
  for (const [key, group] of groups) {
    const [first, ...others] = group.entries;
    for (const other of others)
      for (const field of group.fields)
        if (!same(first.spec[field], other.spec[field]))
          return `${key}: ${other.name} differs from ${first.name} in ${field}`;
  }
  return null;
}

function checkList(conditions, conditionsDir) {
  const entries = conditions.specs.map(({ file, sha256: recorded }) => {
    const read = readSpec(join(conditionsDir, file), file);
    if (read.error) throw new Drift(1, read.error);
    if (sha256(read.bytes) !== recorded)
      throw new Drift(1, `${file} differs from its recorded sha256`);
    return { name: file, spec: read.spec, sha256: recorded };
  });
  if (conditions.stage === 'e1' && entries.length !== 1)
    throw new Drift(1, `an e1 record lists ${entries.length} specs, not one`);
  for (const entry of entries)
    for (const field of STAGE_ROW)
      if (!same(entry.spec[field], conditions.stageValues[field]))
        throw new Drift(1, `${entry.name} ${field} differs from the stage row of the record`);
  if (conditions.stage !== 'e1') {
    const violation = samenessViolation(conditions.stage, entries);
    if (violation) throw new Drift(1, violation);
  }
  return entries;
}

function checkImage({ spec, conditions, imageDigest, inspectImage, runnerDigest }) {
  if (conditions.imageDigests[spec.baseSha] !== imageDigest)
    throw new Drift(3, 'the image digest differs from the record column of the base commit');
  const image = inspectImage(imageDigest);
  const labels = image?.labels ?? {};
  if (labels[LABELS.baseSha] !== spec.baseSha)
    throw new Drift(3, 'the image label base commit differs from the spec');
  if (labels[LABELS.buildInput] !== canonicalJson(spec.buildInput))
    throw new Drift(3, 'the image label build input differs from the spec');
  if (runnerDigest !== spec.buildInput.runnerDigest)
    throw new Drift(3, "the running runner differs from the spec's runner version");
  return labels;
}

function verifiedFile(specDir, reference, field) {
  let bytes;
  try {
    bytes = readFileSync(join(specDir, reference.path));
  } catch (error) {
    throw new Drift(4, `${field} ${reference.path} is not readable (${error.code ?? error.name})`);
  }
  if (sha256(bytes) !== reference.sha256)
    throw new Drift(4, `${field} ${reference.path} differs from its sha256 in the spec`);
  return bytes;
}

function verifyContents(spec, specDir) {
  const instruction = verifiedFile(specDir, spec.instruction, 'instruction');
  const armDiff = spec.armDiff && verifiedFile(specDir, spec.armDiff, 'arm diff');
  let answerTable = null;
  if (spec.answerTable) {
    const bytes = verifiedFile(specDir, spec.answerTable, 'answer table');
    try {
      answerTable = JSON.parse(bytes.toString('utf8'));
    } catch {
      throw new Drift(4, 'answer table is not JSON');
    }
    const errors = checkJson('answer-table', answerTable);
    if (errors.length) throw new Drift(4, `answer table ${errors[0]}`);
  }
  const hiddenTest = spec.hiddenTest && {
    target: spec.hiddenTest.target,
    command: spec.hiddenTest.command,
    content: verifiedFile(specDir, spec.hiddenTest, 'hidden test'),
  };
  const trialInputs = spec.trialInputs.map((input) => ({
    kind: input.kind,
    target: input.target,
    content: verifiedFile(specDir, input, 'trial input'),
  }));
  return { instruction, armDiff, answerTable, hiddenTest, trialInputs };
}

// Returns { ok: true, spec, specSha256, conditions, conditionsSha256, imageLabels, verified } or
// { ok: false, check, detail }.
// `inspectImage(digest)` returns { labels } or null; `runnerDigest` is the digest of the runner running the check.
export function checkTrial({ specPath, conditionsPath, imageDigest, inspectImage, runnerDigest }) {
  try {
    let conditionsBytes;
    let conditions;
    try {
      conditionsBytes = readFileSync(conditionsPath);
      conditions = JSON.parse(conditionsBytes.toString('utf8'));
    } catch (error) {
      throw new Drift(1, `the condition record is not readable JSON (${error.code ?? error.name})`);
    }
    const errors = checkJson('conditions', conditions);
    if (errors.length) throw new Drift(1, `the condition record ${errors[0]}`);
    checkList(conditions, dirname(conditionsPath));

    const read = readSpec(specPath, basename(specPath));
    const specSha256 = read.bytes && sha256(read.bytes);
    if (read.error || !conditions.specs.some((entry) => entry.sha256 === specSha256))
      throw new Drift(2, `${basename(specPath)} is not in the spec list of the record`);
    const { spec } = read;

    const imageLabels = checkImage({ spec, conditions, imageDigest, inspectImage, runnerDigest });
    const verified = verifyContents(spec, dirname(specPath));
    return {
      ok: true,
      spec,
      specSha256,
      conditions,
      conditionsSha256: sha256(conditionsBytes),
      imageLabels,
      verified,
    };
  } catch (error) {
    if (error instanceof Drift) return { ok: false, check: error.check, detail: error.message };
    throw error;
  }
}
