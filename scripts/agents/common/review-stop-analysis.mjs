// Review stop analysis (`review-stop-analysis/v1`): the rounds and signals of one subject's review history, built from
// the Parent's adjudication records (`review-adjudication/v1`), and the three cells the Parent fills before asking the
// Owner at a quality stop (root, guarantee, options with a recommendation, closure). The values come only from the
// records and the results they name: round, verdict, blocking severity, origin, location and unjudged dispositions.
// The module knows no host path; a host registration reads a table file with it and binds the records itself.
// Rules: docs/development/agent-workflows/qa.md (review rounds, quality stop)
//
// Usage: node scripts/agents/common/review-stop-analysis.mjs build --record <adjudication.json> [--record ...]
//          --out <table.json> [--root <dir>]
//        node scripts/agents/common/review-stop-analysis.mjs check --table <table.json> --round <N of 2 or more> [--root <dir>]
// build lists the records in round order (a round may have several records) and writes the table with empty cells:
// exit 0, 1 when a record breaks the adjudication rules or the list conditions (no table), 2 for input errors. A short
// table (the cause record at the second same-root round) builds; only check decides whether it is complete.
// check prints one JSON object { issue, table, cellsMissing } for a registration of round N: exit 0 when the table
// is valid, 1 when it is invalid or stale (`issue`), 2 for input errors (missing option, no table file). Cells are
// reported, not judged: the registration requires them only when its judged value is a quality stop.
// Record paths resolve from --root (default: the current directory); the table keeps a path inside the root relative
// to it and any other path absolute.

import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import * as adjudication from './review-adjudication.mjs';

class InputError extends Error {}

export const SCHEMA = 'review-stop-analysis/v1';
// Consecutive non-PASS rounds of one subject that make a quality stop (qa.md review rounds).
export const QUALITY_STOP_ROUNDS = 3;
export const BLOCKING_SEVERITIES = ['critical', 'high', 'medium'];
export const OPTION_KINDS = ['change-guarantee', 'drop-scope', 'fix-case', 'other'];

const isText = (value) => typeof value === 'string' && value.trim().length > 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const digestOf = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const invalid = (detail) => `stop-analysis-invalid: ${detail}`;
const stale = (detail) => `stop-analysis-stale: ${detail}`;

// A path inside the root stays relative to it; any other path is absolute.
function tablePath(root, path) {
  const absolute = resolve(root, path);
  const inside = relative(root, absolute);
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : absolute;
}

function readBytes(root, path) {
  try {
    const file = resolve(root, path);
    if (!lstatSync(file).isFile()) return null;
    return readFileSync(file);
  } catch {
    return null;
  }
}

// One record read for the table: its digest, its value and the results its reviews name, or an issue. A record or a
// result a move bundle relocated is read at its new place (readableEvidencePath, during the transition).
const readableEvidencePath = (root, path) => adjudication.readableEvidencePath(root, path);
function readRecord(root, path) {
  const bytes = readBytes(root, readableEvidencePath(root, path));
  if (bytes === null) return { issue: `record ${path} is not a readable file` };
  let record;
  try {
    record = JSON.parse(bytes);
  } catch {
    return { issue: `record ${path} is not JSON` };
  }
  if (!isObject(record) || record.schema !== adjudication.SCHEMA)
    return { issue: `record ${path} is not a ${adjudication.SCHEMA} record` };
  const results = new Map();
  const violations = adjudication.validateAdjudication(record, (resultPath) => {
    const result = JSON.parse(
      readFileSync(resolve(root, readableEvidencePath(root, resultPath)), 'utf8'),
    );
    results.set(resultPath, result);
    return result;
  });
  if (violations.length)
    return {
      issue: `record ${path} breaks the adjudication rules (${violations
        .slice(0, 3)
        .map(({ kind, id }) => `${kind}${id ? ` ${id}` : ''}`)
        .join(', ')})`,
    };
  return { path: tablePath(root, path), digest: digestOf(bytes), record, results };
}

// The values one round's records give: PASS only when every result of every record is PASS (as the review ledger's
// subject rows count a round), the blocking findings with their record severity and origin and the result location,
// and the raised unjudged lines.
function roundOf(round, entries) {
  const records = entries.map(({ path, digest, record }) => ({
    path,
    digest,
    taskIds: record.reviews.map(({ taskId }) => taskId),
  }));
  const verdict = entries.every(({ record, results }) =>
    record.reviews.every(({ resultPath }) => results.get(resultPath)?.verdict === 'PASS'),
  )
    ? 'PASS'
    : 'non-PASS';
  const blocking = entries.flatMap(({ record, results }) => {
    const located = new Map();
    for (const { taskId, resultPath } of record.reviews) {
      const result = results.get(resultPath);
      adjudication.resultFindingIds(taskId, result).forEach((id, index) => {
        const location = result.findings[index]?.location;
        located.set(id, isText(location) ? location : null);
      });
    }
    return record.findings
      .filter(({ severity }) => BLOCKING_SEVERITIES.includes(severity))
      .map(({ id, severity, origin }) => ({
        id,
        severity,
        origin: origin ?? null,
        location: located.get(id) ?? null,
      }));
  });
  const unjudgedRaised = entries.reduce(
    (sum, { record }) =>
      sum + (record.unjudged ?? []).filter(({ disposition }) => disposition === 'raised').length,
    0,
  );
  return { round, records, verdict, blocking, unjudgedRaised };
}

// trailingNonPass counts non-PASS rounds back from the last one; previouslyMissedRun counts rounds back from the last
// one whose blocking findings are one or more and all previously-missed (a round without blocking stops it);
// sameLocation keys blocking locations before their first colon and keeps the keys two or more rounds share.
function signalsOf(rounds) {
  let trailingNonPass = 0;
  for (const { verdict } of [...rounds].reverse()) {
    if (verdict === 'PASS') break;
    trailingNonPass += 1;
  }
  let previouslyMissedRun = 0;
  for (const { blocking } of [...rounds].reverse()) {
    if (!blocking.length || !blocking.every(({ origin }) => origin === 'previously-missed')) break;
    previouslyMissedRun += 1;
  }
  const byKey = new Map();
  for (const { round, blocking } of rounds)
    for (const { location } of blocking) {
      if (location === null) continue;
      const key = location.split(':')[0];
      if (!key) continue;
      byKey.set(key, new Set([...(byKey.get(key) ?? []), round]));
    }
  const sameLocation = [...byKey]
    .filter(([, found]) => found.size >= 2)
    .map(([key, found]) => ({ key, rounds: [...found].sort((a, b) => a - b) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return {
    trailingNonPass,
    qualityStop: trailingNonPass >= QUALITY_STOP_ROUNDS,
    previouslyMissedRun,
    sameLocation,
  };
}

// The list conditions every table meets: one subject, each record under its own round, rounds that follow one another
// and no record twice. A registration of round N adds that the last round is N-1 and that the table starts at round 1,
// holds a PASS round or spans three rounds, so qualityStop is decided (decidedIssue).
function listIssue(subject, rounds) {
  for (const { round, records } of rounds)
    for (const { record, path } of records) {
      if (record.subject !== subject) return invalid(`record ${path} is of another subject`);
      if (record.round !== round)
        return invalid(`record ${path} is round ${record.round}, listed under round ${round}`);
    }
  for (let index = 1; index < rounds.length; index += 1)
    if (rounds[index].round !== rounds[index - 1].round + 1)
      return invalid(
        `round ${rounds[index - 1].round} is followed by round ${rounds[index].round}`,
      );
  const digests = rounds.flatMap(({ records }) => records.map(({ digest }) => digest));
  const twice = digests.find((digest, index) => digests.indexOf(digest) !== index);
  if (twice) return invalid(`record ${twice} is listed twice`);
  return null;
}
function decidedIssue(rounds) {
  return rounds[0].round === 1 ||
    rounds.some(({ verdict }) => verdict === 'PASS') ||
    rounds.length >= QUALITY_STOP_ROUNDS
    ? null
    : invalid(
        `the table neither starts at round 1, holds a PASS round nor spans ${QUALITY_STOP_ROUNDS} rounds`,
      );
}

const emptyCells = () => ({ root: '', guarantee: '', options: [], recommended: null, closure: [] });
function tableOf(subject, groups) {
  const rounds = groups.map(({ round, entries }) => roundOf(round, entries));
  return { schema: SCHEMA, subject, rounds, signals: signalsOf(rounds) };
}

// Builds the table of the records given in round order. Returns { table, issues }: table is null with issues.
export function buildStopAnalysis(recordPaths, { root = process.cwd() } = {}) {
  const issues = [];
  const entries = [];
  for (const path of recordPaths) {
    const read = readRecord(root, path);
    if (read.issue) issues.push(invalid(read.issue));
    else entries.push(read);
  }
  if (!entries.length && !issues.length) issues.push(invalid('no record'));
  if (issues.length) return { table: null, issues };
  const groups = [];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && last.round === entry.record.round) last.entries.push(entry);
    else if (last && entry.record.round < last.round)
      return {
        table: null,
        issues: [invalid(`record ${entry.path} is listed after round ${last.round}`)],
      };
    else groups.push({ round: entry.record.round, entries: [entry] });
  }
  const subject = entries[0].record.subject;
  const listed = groups.map(({ round, entries: group }) => ({ round, records: group }));
  const issue = listIssue(subject, listed);
  if (issue) return { table: null, issues: [issue] };
  // A table for a cause record at the second same-root round may be short; the registration's check decides whether
  // it is complete for that round.
  return { table: { ...tableOf(subject, groups), ...emptyCells() }, issues: [] };
}

// The cells a quality stop wants, by name: root, guarantee, options (labels, the four kinds, one change-guarantee and
// one drop-scope option), recommended (an option number from 1) and, when the recommended option fixes the case, a
// closure whose elements each name their observation.
export function cellsMissing(table) {
  const missing = [];
  if (!isText(table?.root)) missing.push('root');
  if (!isText(table?.guarantee)) missing.push('guarantee');
  const options = Array.isArray(table?.options) ? table.options : null;
  if (!options) missing.push('options');
  (options ?? []).forEach((option, index) => {
    if (!isText(option?.label)) missing.push(`option ${index + 1} label`);
    if (!OPTION_KINDS.includes(option?.kind)) missing.push(`option ${index + 1} kind`);
  });
  for (const kind of ['change-guarantee', 'drop-scope'])
    if (!(options ?? []).some((option) => option?.kind === kind)) missing.push(`${kind} option`);
  const recommended = table?.recommended;
  const chosen =
    Number.isInteger(recommended) && recommended >= 1 && recommended <= (options ?? []).length
      ? options[recommended - 1]
      : null;
  if (!chosen) missing.push('recommended');
  if (chosen?.kind === 'fix-case') {
    const closure = Array.isArray(table?.closure) ? table.closure : [];
    if (!closure.length) missing.push('closure');
    closure.forEach((element, index) => {
      if (!isText(element?.element)) missing.push(`closure ${index + 1} element`);
      if (!isText(element?.observation)) missing.push(`closure ${index + 1} observation`);
    });
  }
  return missing;
}
export const cellsIssue = (missing) => `stop-analysis-cells-missing: ${missing.join(', ')}`;

const ROUND_KEYS = ['round', 'records', 'verdict', 'blocking', 'unjudgedRaised'];
// Checks a table value for a registration of round N: its shape, the list conditions with a last round of N-1, every
// record's current bytes and the rounds and signals those records rebuild. Returns { issue, table, cellsMissing }:
// issue is null for a valid table; table is the rebuilt table (rounds and signals) when the records could be read.
export function checkStopAnalysis(value, { root = process.cwd(), round } = {}) {
  // The table binds to a registration round; a call without one is a caller error, not a check that skips it.
  if (!(Number.isInteger(round) && round >= 2))
    throw new TypeError('checkStopAnalysis needs the registration round (an integer of 2 or more)');
  const result = (issue, table = null) => ({
    issue,
    table,
    cellsMissing: issue === null ? cellsMissing(value) : [],
  });
  if (!isObject(value) || value.schema !== SCHEMA)
    return result(invalid(`schema must be ${SCHEMA}`));
  if (!isText(value.subject)) return result(invalid('subject must be a non-empty string'));
  const shaped =
    Array.isArray(value.rounds) &&
    value.rounds.length > 0 &&
    value.rounds.every(
      (entry) =>
        isObject(entry) &&
        Number.isInteger(entry.round) &&
        entry.round >= 1 &&
        Array.isArray(entry.records) &&
        entry.records.length > 0 &&
        entry.records.every(
          (record) => isObject(record) && isText(record.path) && isText(record.digest),
        ),
    );
  if (!shaped)
    return result(invalid('rounds must list each round with its records (path, digest)'));
  const last = value.rounds.at(-1).round;
  if (last !== round - 1) return result(invalid(`the last round is ${last}, not ${round - 1}`));
  const digests = value.rounds.flatMap(({ records }) => records.map(({ digest }) => digest));
  const twice = digests.find((digest, index) => digests.indexOf(digest) !== index);
  if (twice) return result(invalid(`record ${twice} is listed twice`));
  // Every listed record still has its bytes.
  for (const { records } of value.rounds)
    for (const { path, digest } of records) {
      const bytes = readBytes(root, readableEvidencePath(root, path));
      if (bytes === null) return result(stale(`record ${path} is no longer a readable file`));
      if (digestOf(bytes) !== digest)
        return result(stale(`record ${path} changed since the table was built`));
    }
  const groups = [];
  for (const { round: listedRound, records } of value.rounds) {
    const entries = [];
    for (const { path } of records) {
      const read = readRecord(root, path);
      if (read.issue) return result(invalid(read.issue));
      // The rebuilt table keeps the listed path: registrations read one table from different roots.
      entries.push({ ...read, path });
    }
    groups.push({ round: listedRound, entries });
  }
  const issue = listIssue(
    value.subject,
    groups.map(({ round: listedRound, entries }) => ({ round: listedRound, records: entries })),
  );
  if (issue) return result(issue);
  const rebuilt = tableOf(value.subject, groups);
  const decided = decidedIssue(rebuilt.rounds);
  if (decided) return result(decided, rebuilt);
  const shown = value.rounds.map((entry) =>
    Object.fromEntries(ROUND_KEYS.map((key) => [key, entry[key]])),
  );
  const same =
    isDeepStrictEqual(shown, rebuilt.rounds) && isDeepStrictEqual(value.signals, rebuilt.signals);
  if (!same)
    return result(stale('the rounds or signals differ from what the records rebuild'), rebuilt);
  return result(null, rebuilt);
}

function parseOptions(argv) {
  const [command, ...rest] = argv;
  if (command !== 'build' && command !== 'check')
    throw new InputError('usage: review-stop-analysis build|check …');
  try {
    const { values, positionals } = parseArgs({
      args: rest,
      allowPositionals: false,
      options: {
        root: { type: 'string' },
        record: { type: 'string', multiple: true },
        out: { type: 'string' },
        table: { type: 'string' },
        round: { type: 'string' },
      },
    });
    return { command, values, positionals };
  } catch (error) {
    throw new InputError(error.message);
  }
}

export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const { command, values } = parseOptions(argv);
    const root = resolve(cwd, values.root ?? '.');
    if (command === 'build') {
      if (!values.record?.length || !values.out)
        throw new InputError(
          'usage: review-stop-analysis build --record <adjudication.json> [--record ...] --out <table.json> [--root <dir>]',
        );
      const { table, issues } = buildStopAnalysis(values.record, { root });
      if (!table) {
        for (const issue of issues) log(issue);
        return 1;
      }
      writeFileSync(resolve(cwd, values.out), `${JSON.stringify(table, null, 2)}\n`);
      log(
        `table ${values.out} rounds ${table.rounds.length} qualityStop ${table.signals.qualityStop}`,
      );
      return 0;
    }
    if (!values.table || !/^([2-9]|[1-9]\d+)$/u.test(values.round ?? ''))
      throw new InputError(
        'usage: review-stop-analysis check --table <table.json> --round <N of 2 or more> [--root <dir>]',
      );
    const bytes = readBytes(cwd, values.table);
    if (bytes === null) throw new InputError(`${values.table}: no such file`);
    let value;
    try {
      value = JSON.parse(bytes);
    } catch {
      value = undefined;
    }
    const checked =
      value === undefined
        ? { issue: invalid('the table is not JSON'), table: null, cellsMissing: [] }
        : checkStopAnalysis(value, { root, round: Number(values.round) });
    log(JSON.stringify(checked));
    return checked.issue === null ? 0 : 1;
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
