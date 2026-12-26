// Review adjudication record (`review-adjudication/v1`): the Parent's disposition of every finding of one review
// round, written next to the review results. The validator checks the record against the results it names.
// Rules and usage: docs/development/agent-workflows/review-criteria/README.md
//
// Usage: node scripts/agents/common/review-adjudication.mjs [--root <repo>] [--json] <adjudication.json...>
// Exit 0 = every record is valid, 1 = violations, 2 = input error (no file, missing file, not a JSON object, unknown
// option, root outside a git repository). `resultPath` is resolved from --root (default: the current git repository).
// This command is the check at writing time: with a root it also checks the fixRef of every fixed finding and the log
// path of every parent-checked line. A caller that passes no root (round 2 review inputs, the builder group check)
// keeps the older rules.
//
// Record: { schema: 'review-adjudication/v1', subject, round, confirm?: 1, reviews: [{ taskId, resultPath }],
//           findings: [{ id, severity, disposition, reason?, duplicateOf?, origin?, fixRef?,
//                        downgradeBasis?: { kind, evidence } }],
//           unjudged?: [{ id, disposition, reason }] }
// The confirm rule (every line of confirmLines settled) is on for a record with `confirm: 1` or a review registered
// under it (`confirm: 1` in the open record beside its result); the summary counts the records it is off for. Ledger
// readers, round 2 review inputs and the stop analysis never turn it on, so an older record keeps its verdict.
// Finding ids: a result finding's own `id`, otherwise `<taskId>#<index in the result findings array, from 0>`.
// Unjudged ids: `<taskId>#u<index in the result unjudgedBehaviors array, from 0>`; every line needs one disposition.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { readableEvidencePath } from '../../artifacts/paths.mjs';
import { reviewCriteriaSeverities } from './review-criteria-selection.mjs';

// How every reader of a record opens it and the results it names during the transition: at the written path while its
// file is there, else where a move bundle relocated it (the stop analysis reads records through this module only).
export { readableEvidencePath };

class InputError extends Error {}

export const SCHEMA = 'review-adjudication/v1';
// Same values as the finding severity of the cross-model-handoff/v1 result contract.
export const SEVERITIES = ['critical', 'high', 'medium', 'low'];
// `fixed` closes a finding during the review rounds; the other four are the QA dispositions after PASS.
export const DISPOSITIONS = ['fixed', 'fixed-mechanical', 'deferred', 'rejected', 'pre-existing'];
// A fixed finding names what fixed it (fixRef): a 40-character commit SHA the root repository has, a `sha256:` snapshot
// digest or a repository-relative path that exists (not the root itself). A duplicate follows the fix of the finding it duplicates.
export const FIX_DISPOSITIONS = ['fixed', 'fixed-mechanical'];
export const ORIGINS = ['fix-induced', 'previously-missed', 're-raised'];
// A behavior the reviewer left unjudged is outside this change, raised as a finding, a follow-up, checked by the
// Parent with no defect found (its reason names that reproduction or comparison log by a repository path in
// backticks), or a defect that was there before this change.
export const UNJUDGED_DISPOSITIONS = [
  'out-of-scope',
  'raised',
  'follow-up',
  'parent-checked',
  'pre-existing',
];
// Why a finding may have a lower severity than its criterion default (qa.md Severity): no behavior, verdict or result
// changes; another check or guard already stops it; only human-readable text or comments differ.
export const DOWNGRADE_KINDS = ['no-behavior-change', 'covered-elsewhere', 'wording-only'];
// The two fixRef kinds: a ledger reader counts them as legacy and keeps building rows from such a record.
export const FIX_REF_KINDS = ['missing-fix-ref', 'invalid-fix-ref'];
// Violation kinds of records written before today's rules (measured on the real records at P6 PR ② start: pre-schema
// records, an old checkout path, results under a clone root and copied records) plus the two fixRef kinds. A ledger
// reader counts a record whose violations are all of these kinds as legacy instead of failing (Owner 7.2).
export const LEGACY_VIOLATION_KINDS = [
  'unknown-key',
  'invalid-field',
  'unknown-finding',
  'unknown-unjudged',
  'result-unreadable',
  'duplicate-review',
  ...FIX_REF_KINDS,
];
const RECORD_KEYS = ['schema', 'subject', 'round', 'confirm', 'reviews', 'findings', 'unjudged'];
const FINDING_KEYS = [
  'id',
  'severity',
  'disposition',
  'reason',
  'duplicateOf',
  'origin',
  'fixRef',
  'downgradeBasis',
];
const UNJUDGED_KEYS = ['id', 'disposition', 'reason'];
const NEEDS_REASON = ['deferred', 'rejected'];

const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function resultFindingIds(taskId, result) {
  return result.findings.map((finding, index) =>
    isText(finding?.id) ? finding.id : `${taskId}#${index}`,
  );
}

export function resultUnjudgedIds(taskId, result) {
  return Array.isArray(result.unjudgedBehaviors)
    ? result.unjudgedBehaviors.map((_, index) => `${taskId}#u${index}`)
    : [];
}

const COMMIT = /^[0-9a-f]{40}$/u;
const SNAPSHOT_DIGEST = /^sha256:[0-9a-f]{64}$/u;
const commits = new Map();

function commitExists(root, sha) {
  const key = `${root}\0${sha}`;
  if (!commits.has(key))
    try {
      execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root, stdio: 'ignore' });
      commits.set(key, true);
    } catch {
      commits.set(key, false);
    }
  return commits.get(key);
}

// A repository-relative path that exists under root: not absolute, no `..` segment and not the root itself.
function repositoryPath(root, value) {
  if (typeof value !== 'string' || !value.trim() || isAbsolute(value)) return false;
  const path = normalize(value);
  if (path === '.' || path === `.${sep}` || path.split(sep).includes('..')) return false;
  return existsSync(resolve(root, value));
}

function fixRefProblem(root, fixRef) {
  if (typeof fixRef !== 'string' || !fixRef.trim()) return 'fixRef must be a non-empty string';
  if (COMMIT.test(fixRef))
    return commitExists(root, fixRef) ? null : `commit ${fixRef} is not in the root repository`;
  if (SNAPSHOT_DIGEST.test(fixRef) || repositoryPath(root, fixRef)) return null;
  return 'fixRef must be a 40-character commit SHA, a sha256:<64 hex> snapshot digest or an existing repository path';
}

// A backtick span of the reason that is an existing repository path.
const namesRepositoryPath = (root, reason) =>
  [...reason.matchAll(/`([^`]+)`/gu)].some(([, span]) => repositoryPath(root, span.trim()));

// The ids the reviewed results of a record have, for a detail about one they do not have. One that could not be read
// may have more.
const idsOf = (ids, unread) => {
  const list = [...ids];
  return `${unread ? 'those that could be read' : 'they'} have${list.length ? `: ${list.join(', ')}` : ' none'}`;
};
const isBlocking = (severity) => SEVERITIES.includes(severity) && severity !== 'low';
const isDowngrade = (value) =>
  isObject(value) &&
  DOWNGRADE_KINDS.includes(value.kind) &&
  isText(value.reason) &&
  isText(value.location);

// The lines of a PASS result the Parent confirms before the PASS stands (qa.md PASS 확정): every finding but a low one
// whose default severity is low (a severity other than `low` is named in the line), and an unjudged line that is not
// outside the request. `severities` is the default severity by criteria item (reviewCriteriaSeverities); the document
// value wins over the reviewer's `baseSeverity`, which counts only for a finding without an item. `lowWithoutCriterion`
// counts the low findings nothing can check.
export function confirmLines(taskId, result, severities) {
  const lines = [];
  let lowWithoutCriterion = 0;
  if (result.verdict !== 'PASS') return { lines, lowWithoutCriterion };
  const ids = resultFindingIds(taskId, result);
  for (const [index, finding] of result.findings.entries()) {
    const severity = finding?.severity ?? null;
    const criteriaItem = String(finding?.criteriaItem ?? '').trim() || null;
    const given = SEVERITIES.includes(finding?.baseSeverity) ? finding.baseSeverity : undefined;
    const baseSeverity = (criteriaItem ? severities.get(criteriaItem) : given) ?? 'unknown';
    if (severity === 'low' && baseSeverity === 'low') {
      if (!criteriaItem) lowWithoutCriterion += 1;
      continue;
    }
    lines.push({
      id: ids[index],
      kind: 'finding',
      ...(severity === 'low' ? {} : { severity }),
      baseSeverity,
      criteriaItem,
      downgrade: isDowngrade(finding?.downgrade) ? finding.downgrade.kind : 'missing',
    });
  }
  for (const [index, id] of resultUnjudgedIds(taskId, result).entries()) {
    const { boundary, behavior } = result.unjudgedBehaviors[index] ?? {};
    if (boundary !== 'outside-scope')
      lines.push({ id, kind: 'unjudged', boundary: 'criteria-undecided', behavior });
  }
  return { lines, lowWithoutCriterion };
}

// `downgradeBasis`: which accepted kind, and the repository path (`:line` or `:from-to` allowed) that shows it.
const isDowngradeBasis = (value) =>
  isObject(value) &&
  Object.keys(value).every((key) => ['kind', 'evidence'].includes(key)) &&
  DOWNGRADE_KINDS.includes(value.kind) &&
  isText(value.evidence);
const showsDowngrade = (root, basis) =>
  isDowngradeBasis(basis) && repositoryPath(root, basis.evidence.replace(/:\d+(?:-\d+)?$/u, ''));

// How a record settles one confirm line: `confirmed` (the PASS may stand), `raised` (it may not) or null with the
// problem. A duplicate follows the finding it names, unless the Parent raised the duplicate itself.
export function confirmOutcome(record, line, root) {
  if (line.kind === 'unjudged') {
    const entry = record.unjudged?.find?.((value) => value?.id === line.id);
    if (entry?.disposition === 'raised') return { outcome: 'raised' };
    if (
      ['parent-checked', 'pre-existing'].includes(entry?.disposition) &&
      isText(entry.reason) &&
      namesRepositoryPath(root, entry.reason)
    )
      return { outcome: 'confirmed' };
    return {
      outcome: null,
      problem:
        'an undecided line needs raised, or parent-checked or pre-existing with a reason naming a repository log path in backticks',
    };
  }
  const find = (id) => record.findings?.find?.((entry) => entry?.id === id);
  const finding = find(line.id);
  const raised = (entry) => isBlocking(entry?.severity) && entry.disposition !== 'rejected';
  const target = finding?.duplicateOf === undefined ? finding : find(finding.duplicateOf);
  if (raised(finding) || raised(target)) return { outcome: 'raised' };
  if (target?.disposition === 'rejected' || showsDowngrade(root, target?.downgradeBasis))
    return { outcome: 'confirmed' };
  return {
    outcome: null,
    problem: `a finding to confirm (default severity ${line.baseSeverity}) needs a downgradeBasis (${DOWNGRADE_KINDS.join(', ')} with an existing repository path), a severity of medium or higher, or rejected`,
  };
}

// How a record settles a whole PASS result: its confirm lines, and every other line the Parent raised, since a raised
// defect stops the PASS whichever line carries it.
export function confirmResult(record, taskId, result, lines, root) {
  const outcomeOf = (line) => confirmOutcome(record, line, root).outcome;
  const settled = lines.map((line) => ({ id: line.id, outcome: outcomeOf(line) }));
  const listed = new Set(lines.map(({ id }) => id));
  for (const [kind, ids] of [
    ['finding', resultFindingIds(taskId, result)],
    ['unjudged', resultUnjudgedIds(taskId, result)],
  ])
    for (const id of ids)
      if (!listed.has(id) && outcomeOf({ id, kind }) === 'raised')
        settled.push({ id, outcome: 'raised' });
  return {
    outcome: settled.some(({ outcome }) => outcome === 'raised') ? 'raised' : 'confirmed',
    lines: settled,
  };
}

// `readResult(resultPath)` returns the parsed result or throws. Returns violations `{ kind, id?, detail }`.
// With `root` (the repository fixRef and log paths resolve against) the fixRef and parent-checked rules apply;
// without it only the older rules do. `confirm: true` adds the confirm rule, which needs a root; `linesOf(taskId)` may
// give the lines a settlement already recorded for a review, else they come from the root's criteria documents.
export function validateAdjudication(
  record,
  readResult,
  { root, confirm = false, linesOf = () => undefined } = {},
) {
  if (confirm && root === undefined) throw new TypeError('the confirm rule needs a root');
  const violations = [];
  const add = (kind, detail, id) => violations.push(id ? { kind, id, detail } : { kind, detail });
  const severities = confirm ? reviewCriteriaSeverities(root) : null;
  const toConfirm = [];
  for (const key of Object.keys(record))
    if (!RECORD_KEYS.includes(key)) add('unknown-key', `unknown record key ${key}`);
  if (record.schema !== SCHEMA) add('invalid-field', `schema must be ${SCHEMA}`);
  if (!isText(record.subject)) add('invalid-field', 'subject must be a non-empty string');
  if (!(Number.isInteger(record.round) && record.round >= 1))
    add('invalid-field', 'round must be a positive integer');
  if (record.confirm !== undefined && record.confirm !== 1)
    add('invalid-field', 'confirm must be 1');

  const known = new Map();
  const knownUnjudged = new Set();
  const reviews = Array.isArray(record.reviews) ? record.reviews : [];
  if (reviews.length === 0) add('invalid-field', 'reviews must be a non-empty array');
  const taskIds = new Set();
  for (const review of reviews) {
    if (!isObject(review) || !isText(review.taskId) || !isText(review.resultPath)) {
      add('invalid-field', 'each review needs taskId and resultPath');
      continue;
    }
    if (taskIds.has(review.taskId)) {
      add('invalid-field', `review ${review.taskId} is listed twice`);
      continue;
    }
    taskIds.add(review.taskId);
    let result;
    try {
      result = readResult(review.resultPath);
    } catch (error) {
      add('result-unreadable', `${review.resultPath}: ${error.message}`);
      continue;
    }
    if (!isObject(result) || !Array.isArray(result.findings)) {
      add('result-unreadable', `${review.resultPath}: no findings array`);
      continue;
    }
    for (const [index, id] of resultFindingIds(review.taskId, result).entries()) {
      if (known.has(id)) add('duplicate-result-id', 'two reviewed findings carry this id', id);
      known.set(id, result.findings[index]);
    }
    for (const id of resultUnjudgedIds(review.taskId, result)) knownUnjudged.add(id);
    if (confirm)
      toConfirm.push(
        ...(linesOf(review.taskId) ?? confirmLines(review.taskId, result, severities).lines),
      );
  }

  const unread = violations.some(({ kind }) => kind === 'result-unreadable');

  const findings = Array.isArray(record.findings) ? record.findings : [];
  if (!Array.isArray(record.findings)) add('invalid-field', 'findings must be an array');
  const byId = new Map();
  for (const finding of findings) {
    if (!isObject(finding) || !isText(finding.id)) {
      add('invalid-field', 'each finding needs an id');
      continue;
    }
    if (byId.has(finding.id)) {
      add('duplicate-finding', 'finding is adjudicated more than once', finding.id);
      continue;
    }
    byId.set(finding.id, finding);
  }
  for (const [id, finding] of byId) {
    for (const key of Object.keys(finding))
      if (!FINDING_KEYS.includes(key)) add('unknown-key', `unknown finding key ${key}`, id);
    if (!known.has(id)) {
      add(
        'unknown-finding',
        `no reviewed result has this finding; ${idsOf(known.keys(), unread)}`,
        id,
      );
      continue;
    }
    if (!SEVERITIES.includes(finding.severity))
      add('invalid-field', `severity must be one of ${SEVERITIES.join(', ')}`, id);
    if (!DISPOSITIONS.includes(finding.disposition))
      add('invalid-field', `disposition must be one of ${DISPOSITIONS.join(', ')}`, id);
    if (NEEDS_REASON.includes(finding.disposition) && !isText(finding.reason))
      add('missing-reason', `${finding.disposition} needs a reason`, id);
    if (finding.reason !== undefined && typeof finding.reason !== 'string')
      add('invalid-field', 'reason must be a string', id);
    if (root === undefined) {
      if (finding.fixRef !== undefined && !isText(finding.fixRef))
        add('invalid-field', 'fixRef must be a non-empty string', id);
    } else if (finding.fixRef !== undefined) {
      const problem = fixRefProblem(root, finding.fixRef);
      if (problem) add('invalid-fix-ref', problem, id);
    } else if (FIX_DISPOSITIONS.includes(finding.disposition) && finding.duplicateOf === undefined)
      add(
        'missing-fix-ref',
        `${finding.disposition} needs a fixRef: a 40-character commit SHA, a sha256 snapshot digest or a repository path`,
        id,
      );
    if (finding.downgradeBasis !== undefined && !isDowngradeBasis(finding.downgradeBasis))
      add(
        'invalid-field',
        `downgradeBasis must be { kind, evidence } with a kind of ${DOWNGRADE_KINDS.join(', ')}`,
        id,
      );
    if (finding.origin !== undefined && !ORIGINS.includes(finding.origin))
      add('invalid-field', `origin must be one of ${ORIGINS.join(', ')}`, id);
    else if (finding.origin === undefined && record.round >= 2)
      add('missing-origin', 'round 2 and later findings need an origin', id);
    if (finding.duplicateOf !== undefined) {
      const target = byId.get(finding.duplicateOf);
      if (finding.duplicateOf === id || !target || target.duplicateOf !== undefined)
        add(
          'invalid-duplicate',
          'duplicateOf must name another, non-duplicate finding of this record',
          id,
        );
      else if (target.disposition !== finding.disposition)
        add('invalid-duplicate', `a duplicate follows ${target.id} (${target.disposition})`, id);
    }
  }
  for (const id of known.keys())
    if (!byId.has(id)) add('missing-finding', 'result finding has no disposition', id);

  if (record.unjudged !== undefined && !Array.isArray(record.unjudged))
    add('invalid-field', 'unjudged must be an array');
  const unjudged = new Map();
  for (const line of Array.isArray(record.unjudged) ? record.unjudged : []) {
    if (!isObject(line) || !isText(line.id)) {
      add('invalid-field', 'each unjudged line needs an id');
      continue;
    }
    if (unjudged.has(line.id)) {
      add('duplicate-unjudged', 'unjudged line is adjudicated more than once', line.id);
      continue;
    }
    unjudged.set(line.id, line);
    for (const key of Object.keys(line))
      if (!UNJUDGED_KEYS.includes(key)) add('unknown-key', `unknown unjudged key ${key}`, line.id);
    if (!knownUnjudged.has(line.id)) {
      add(
        'unknown-unjudged',
        `no reviewed result has this unjudged line; ${idsOf(knownUnjudged, unread)}`,
        line.id,
      );
      continue;
    }
    if (!UNJUDGED_DISPOSITIONS.includes(line.disposition))
      add(
        'invalid-field',
        `disposition must be one of ${UNJUDGED_DISPOSITIONS.join(', ')}`,
        line.id,
      );
    if (!isText(line.reason)) add('missing-reason', 'an unjudged line needs a reason', line.id);
    else if (
      line.disposition === 'parent-checked' &&
      root !== undefined &&
      !namesRepositoryPath(root, line.reason)
    )
      add(
        'missing-reason',
        'parent-checked needs a reason naming its reproduction or comparison log by a repository path in backticks',
        line.id,
      );
  }
  for (const id of knownUnjudged)
    if (!unjudged.has(id)) add('missing-unjudged', 'unjudged line has no disposition', id);
  for (const line of toConfirm) {
    // A line without a disposition is already a missing-finding or missing-unjudged violation.
    if (!(line.kind === 'finding' ? byId : unjudged).has(line.id)) continue;
    const { problem } = confirmOutcome(record, line, root);
    if (problem) add(`unconfirmed-${line.kind}`, problem, line.id);
  }
  return violations;
}

function adjudicationFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return adjudicationFiles(path);
    return entry.isFile() && entry.name.endsWith('-adjudication.json') ? [path] : [];
  });
}

// Reads every `*-adjudication.json` under the directories for a ledger reader (both hosts). Returns the record of each
// reviewer task it names (`valid` as before the fixRef rules, so such a record keeps its counted dispositions), the
// violations of records that are not legacy, and the legacy count: records whose violations are all of
// LEGACY_VIOLATION_KINDS, with their violations by kind. A task two records name is a violation of the later one.
export function readAdjudicationRecords(root, directories) {
  const byTask = new Map();
  const byFile = new Map();
  const add = (file, violation) => byFile.get(file).push({ file, ...violation });
  for (const path of directories.flatMap(adjudicationFiles).sort()) {
    const file = relative(root, path);
    byFile.set(file, []);
    let record;
    try {
      record = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      add(file, { kind: 'record-unreadable', detail: error.message });
      continue;
    }
    // A result a move bundle relocated is read at its new place (readableEvidencePath, during the transition).
    const readResult = (resultPath) =>
      JSON.parse(readFileSync(resolve(root, readableEvidencePath(root, resultPath)), 'utf8'));
    const found = isObject(record)
      ? validateAdjudication(record, readResult, { root })
      : [{ kind: 'record-unreadable', detail: 'not a JSON object' }];
    for (const violation of found) add(file, violation);
    const valid = found.every(({ kind }) => FIX_REF_KINDS.includes(kind));
    for (const review of Array.isArray(record?.reviews) ? record.reviews : []) {
      if (typeof review?.taskId !== 'string') continue;
      if (byTask.has(review.taskId)) {
        add(file, {
          kind: 'duplicate-review',
          id: review.taskId,
          detail: `already adjudicated in ${byTask.get(review.taskId).file}`,
        });
        continue;
      }
      byTask.set(review.taskId, { file, record, valid });
    }
  }
  const violations = [];
  const legacy = { records: 0, reasons: {} };
  for (const found of byFile.values()) {
    if (found.length && found.every(({ kind }) => LEGACY_VIOLATION_KINDS.includes(kind))) {
      legacy.records += 1;
      for (const { kind } of found) legacy.reasons[kind] = (legacy.reasons[kind] ?? 0) + 1;
    } else violations.push(...found);
  }
  return { byTask, violations, legacy };
}

function gitRoot(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    throw new InputError(`${cwd} is not in a git repository; pass --root <repo>`);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Whether the confirm rule is on for a record: it says so, or a review it names was registered under the rule (the open
// record the registration wrote beside the result, native-task-helper.mjs). An open record that cannot be read may say
// so too, and does not turn the rule off.
function confirmMarked(root, record) {
  if (record.confirm === 1) return true;
  return (Array.isArray(record.reviews) ? record.reviews : []).some((review) => {
    if (typeof review?.resultPath !== 'string' || !review.resultPath.endsWith('.result.json'))
      return false;
    const beside = review.resultPath.replace(/\.result\.json$/u, '.open.json');
    const path = resolve(root, readableEvidencePath(root, beside));
    if (!existsSync(path)) return false;
    try {
      const open = readJson(path);
      return !isObject(open) || open.confirm === 1;
    } catch {
      return true;
    }
  });
}

function readRecord(path) {
  let record;
  try {
    record = readJson(path);
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
  if (!isObject(record)) throw new InputError(`${path}: not a JSON object`);
  return record;
}

function parseOptions(argv) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: { root: { type: 'string' }, json: { type: 'boolean' } },
    });
  } catch (error) {
    throw new InputError(error.message);
  }
}

function format(result) {
  const lines = result.violations.map(
    ({ file, kind, id, detail }) => `${file}\t${kind}\t${id ?? ''}\t${detail}`,
  );
  const counts = (value) =>
    Object.entries(value)
      .map(([key, count]) => `${key} ${count}`)
      .join(', ') || 'none';
  lines.push(
    Object.entries(result.summary)
      .map(([key, value]) => `${key} ${typeof value === 'object' ? counts(value) : value}`)
      .join(' '),
  );
  return lines.join('\n');
}
// The findings of the records by one field, the values found in contract order (KNU-CFG 14③ goal 17): the
// disposition line of a PR body is copied from them.
function countBy(findings, field, values) {
  return Object.fromEntries(
    values
      .map((value) => [value, findings.filter((finding) => finding?.[field] === value).length])
      .filter(([, count]) => count > 0),
  );
}

export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const { values, positionals } = parseOptions(argv);
    if (!positionals.length)
      throw new InputError(
        'usage: review-adjudication [--root <repo>] [--json] <adjudication.json...>',
      );
    const root = values.root ? resolve(cwd, values.root) : gitRoot(cwd);
    try {
      if (!statSync(root).isDirectory()) throw new Error();
    } catch {
      throw new InputError(`${root}: no such directory`);
    }
    const records = positionals.map((path) => ({ path, record: readRecord(resolve(cwd, path)) }));
    const violations = [];
    const findings = [];
    let withoutConfirm = 0;
    for (const { path, record } of records) {
      const confirm = confirmMarked(root, record);
      if (!confirm) withoutConfirm += 1;
      if (Array.isArray(record.findings)) findings.push(...record.findings);
      const file = relative(root, resolve(cwd, path)) || path;
      for (const violation of validateAdjudication(
        record,
        (resultPath) => readJson(resolve(root, readableEvidencePath(root, resultPath))),
        { root, confirm },
      ))
        violations.push({ file, ...violation });
    }
    const result = {
      summary: {
        files: records.length,
        findings: findings.length,
        violations: violations.length,
        withoutConfirm,
        dispositions: countBy(findings, 'disposition', DISPOSITIONS),
        severities: countBy(findings, 'severity', SEVERITIES),
      },
      violations,
    };
    log(values.json ? JSON.stringify(result, null, 2) : format(result));
    return violations.length ? 1 : 0;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.stack ?? error.message);
    process.exitCode = 2;
  }
}
