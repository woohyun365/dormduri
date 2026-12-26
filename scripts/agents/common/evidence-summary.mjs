// Review evidence summary (OSS-RL P7): the file a reviewer reads before the raw runner outputs. From the runner
// evidence and the files its records name it writes, per record, the name, command, exit, the result fragments of each
// output file (test, pass and fail counts, failed test names and their first failure line; a file in no known format is
// "unknown format" and the reviewer reads it raw), the carried mark and each output's path and digest; the evidence gaps
// the runner declared (`gaps[]`: the check left out, why, and who runs it instead); and the coverage of the code lines
// changed since the basis, from the records' V8 coverage output (`coverageDir`). It is an index of the runner records,
// not raw evidence: the outputs stay where the records name them.
// Rules and usage: docs/development/agent-workflows/adapters/claude-same-host-review.md

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readGit } from './read-git.mjs';

export const SUMMARY_SCHEMA = 'review-evidence-summary/v1';
// Who runs a check the runner left out: the CI of the pushed commit, a run after the review (before merge), the writer
// who merged, after the merge (what only the merged branch shows), or nobody.
export const GAP_RECEIVERS = ['ci', 'post-run', 'post-merge', 'none'];
// The fields two rows are compared by. A `ci` row may also carry `targets`, the CI plan targets that run its check, which
// runner-log-check compares with the CI target list (evidence-selector ci-targets).
export const GAP_FIELDS = ['check', 'reason', 'receiver'];
export const GAP_REASON_MISSING = 'runner-gap-reason-missing';
// A summary lists this many failed tests per output at most; the counts stay whole.
const FAILED_LIMIT = 50;
const FIRST_LINE_LIMIT = 300;

const digestOf = (bytes) => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const text = (value) => typeof value === 'string' && value.trim() !== '';
const CI_TARGET = /^[^\s:]+:\S+$/u;
// A list of at least one CI plan target name.
export const isCiTargets = (value) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((name) => typeof name === 'string' && CI_TARGET.test(name));

// The runner's evidence gaps: each names the check, why it was left out and who runs it instead. A row without a reason
// is refused, so a gap is never an unexplained omission.
export function runnerGapIssues(gaps) {
  if (gaps === undefined) return [];
  if (!Array.isArray(gaps)) return ['gaps must be a list of { check, reason, receiver }'];
  const issues = [];
  for (const [index, gap] of gaps.entries()) {
    if (!gap || typeof gap !== 'object' || Array.isArray(gap)) {
      issues.push(`gaps[${index}] must be { ${GAP_FIELDS.join(', ')} }`);
      continue;
    }
    const keys = Object.keys(gap).sort();
    const targeted = gap.receiver === 'ci' && gap.targets !== undefined;
    if (keys.some((key) => !GAP_FIELDS.includes(key) && !(targeted && key === 'targets')))
      issues.push(`gaps[${index}] fields are ${GAP_FIELDS.join(', ')}`);
    if (targeted && !isCiTargets(gap.targets))
      issues.push(
        `gaps[${index}].targets is a list of at least one CI plan target, each \`<project>:<target>\``,
      );
    if (!text(gap.check)) issues.push(`gaps[${index}].check text`);
    if (!text(gap.reason))
      issues.push(
        `gaps[${index}]: ${GAP_REASON_MISSING}: say why the check was left out (budget, CI runs it, not applicable)`,
      );
    if (!GAP_RECEIVERS.includes(gap.receiver))
      issues.push(`gaps[${index}].receiver is one of ${GAP_RECEIVERS.join(', ')}`);
  }
  return issues;
}

// --- Result fragments -------------------------------------------------------------------------------------------
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/gu;
const NODE_COUNT = /^ℹ (?<key>tests|pass|fail) (?<count>\d+)$/u;
const NODE_FAILING_SECTION = /^✖ failing tests:$/u;
const NODE_FAILED = /^✖ (?<title>.*?)(?: \([^()]*\))?$/u;
const NODE_LOCATION = /^test at (?<file>.+?):\d+:\d+$/u;
const NODE_RESULT_LINE = /^(?:[✔✖﹣ℹ▶] |test at )/u;
const VITEST_SUMMARY = /^Tests {2}(?<result>.+)$/u;
const VITEST_FAILED = /^FAIL {2}(?<title>.+)$/u;
const VITEST_BODY_END = /^(?:⎯|FAIL {2}|Test Files {2}|Tests {2})/u;
const VITEST_SKIP_LINE = /^(?:[❯×✓↓→] |\d+\||\|)/u;

const firstBodyLine = (lines, from, ends, skip = () => false) => {
  for (let index = from; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (ends(line)) return null;
    if (line && !skip(line)) return line.slice(0, FIRST_LINE_LIMIT);
  }
  return null;
};

function nodeResults(lines) {
  const counts = { tests: 0, pass: 0, fail: 0 };
  let seen = false;
  for (const line of lines) {
    const match = NODE_COUNT.exec(line);
    if (!match) continue;
    seen = true;
    counts[match.groups.key] += Number(match.groups.count);
  }
  const section = lines.findIndex((line) => NODE_FAILING_SECTION.test(line));
  const failed = [];
  let file = null;
  for (let index = section < 0 ? 0 : section + 1; index < lines.length; index += 1) {
    const line = lines[index];
    const location = NODE_LOCATION.exec(line);
    if (location) {
      file = location.groups.file;
      continue;
    }
    const match = NODE_FAILED.exec(line);
    if (!match || NODE_FAILING_SECTION.test(line)) continue;
    failed.push({
      name: match.groups.title,
      file,
      firstLine: firstBodyLine(lines, index + 1, (next) => NODE_RESULT_LINE.test(next)),
    });
    file = null;
  }
  return { seen: seen || failed.length > 0, counts: seen ? counts : null, failed };
}

function vitestResults(lines) {
  const at = lines.findLastIndex((line) => VITEST_SUMMARY.test(line));
  const failed = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = VITEST_FAILED.exec(lines[index]);
    if (!match) continue;
    const [file, ...rest] = match.groups.title.split(' > ');
    failed.push({
      name: rest.length ? rest.join(' > ') : match.groups.title,
      file: rest.length ? file : null,
      firstLine: firstBodyLine(
        lines,
        index + 1,
        (next) => VITEST_BODY_END.test(next),
        (next) => VITEST_SKIP_LINE.test(next),
      ),
    });
  }
  if (at < 0) return { seen: failed.length > 0, counts: null, failed };
  const result = VITEST_SUMMARY.exec(lines[at]).groups.result;
  const count = (word) => Number(new RegExp(`(\\d+) ${word}`, 'u').exec(result)?.[1] ?? 0);
  const total = /\((?<total>\d+)\)/u.exec(result)?.groups.total;
  return {
    seen: true,
    counts: {
      tests: total === undefined ? count('failed') + count('passed') : Number(total),
      pass: count('passed'),
      fail: count('failed'),
    },
    failed,
  };
}

// The result fragments of one output: node --test spec reporter or Vitest default reporter output; any other text is
// "unknown" and keeps no counts, so the reviewer reads that output itself. The summary lists `failedLimit` failed tests;
// the selector's shadow record reads every one (Infinity).
export function logResults(content, { failedLimit = FAILED_LIMIT } = {}) {
  const lines = content
    .replace(ANSI, '')
    .split(/\r?\n/u)
    .map((line) => line.trim());
  const node = nodeResults(lines);
  if (node.seen)
    return {
      format: 'node-test',
      ...(node.counts ?? { tests: null, pass: null, fail: null }),
      failed: node.failed.slice(0, failedLimit),
      failedListed: Math.min(node.failed.length, failedLimit),
    };
  const vitest = vitestResults(lines);
  if (vitest.seen)
    return {
      format: 'vitest',
      ...(vitest.counts ?? { tests: null, pass: null, fail: null }),
      failed: vitest.failed.slice(0, failedLimit),
      failedListed: Math.min(vitest.failed.length, failedLimit),
    };
  return { format: 'unknown' };
}

function outputRow(root, path) {
  const absolute = join(root, path);
  if (!existsSync(absolute)) return { path, missing: true };
  const stat = lstatSync(absolute);
  if (!stat.isFile()) return { path, kind: stat.isDirectory() ? 'directory' : 'other' };
  const bytes = readFileSync(absolute);
  return { path, digest: digestOf(bytes), ...logResults(bytes.toString('utf8')) };
}

// --- Changed-line coverage --------------------------------------------------------------------------------------
// Code files and the coverage provider each has in this adapter: Node's V8 coverage measures JavaScript only.
const PROVIDED = new Set(['.js', '.mjs', '.cjs']);
const CODE = new Set([...PROVIDED, '.ts', '.tsx', '.mts', '.cts', '.jsx', '.py', '.sh', '.bash']);
export const COVERAGE_PROVIDER = 'node-v8';

const GIT_OPTIONS = { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 30000 };
const git = (root, args) =>
  spawnSync('git', ['-C', root, '-c', 'core.fsmonitor=false', ...args], GIT_OPTIONS);

// The basis commit, or null when the basis names none (a plan reference, a missing ref).
export function basisCommit(root, basis) {
  if (typeof basis !== 'string' || !basis.trim() || basis.startsWith('-')) return null;
  const run = git(root, ['rev-parse', '--verify', '-q', `${basis}^{commit}`]);
  return run.status === 0 ? run.stdout.trim() : null;
}

// A `+++ ` line's path field: git quotes a path with special characters in C style ("b/l\"q.mjs", octal bytes).
const NAMED_ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };
export function diffPath(field) {
  if (!(field.length > 1 && field.startsWith('"') && field.endsWith('"'))) return field;
  const raw = Buffer.from(field.slice(1, -1), 'utf8');
  const bytes = [];
  for (let index = 0; index < raw.length; index += 1) {
    if (raw[index] !== 0x5c) bytes.push(raw[index]);
    // A byte's three-digit octal escape starts with 0 to 3 (\000 to \377).
    else if (raw[index + 1] >= 0x30 && raw[index + 1] <= 0x33) {
      bytes.push(Number.parseInt(raw.subarray(index + 1, index + 4).toString('latin1'), 8));
      index += 3;
    } else {
      bytes.push(NAMED_ESCAPES[String.fromCharCode(raw[index + 1])] ?? raw[index + 1]);
      index += 1;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

// The lines each code file added or changed since the basis commit (git diff -U0 of the working tree), with untracked
// files counted whole. Paths are repository-relative; a deleted file has no lines. The prefixes are given, so a
// configured diff.noprefix, diff.mnemonicPrefix or other prefix does not move the paths.
export function changedLines(root, commit) {
  const diff = readGit(
    root,
    [
      '-c',
      'core.quotePath=false',
      'diff',
      '-U0',
      '--no-color',
      '--no-ext-diff',
      '--no-renames',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      commit,
      '--',
    ],
    GIT_OPTIONS,
  );
  if (diff.status !== 0) throw new TypeError(`git diff failed: ${diff.stderr.trim()}`);
  const files = new Map();
  let current = null;
  for (const line of diff.stdout.split('\n')) {
    if (line.startsWith('+++ ')) {
      current = line === '+++ /dev/null' ? null : diffPath(line.slice(4)).slice(2);
      if (current !== null && !files.has(current)) files.set(current, []);
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(?<start>\d+)(?:,(?<count>\d+))? @@/u.exec(line);
    if (!hunk || current === null) continue;
    const start = Number(hunk.groups.start);
    const count = hunk.groups.count === undefined ? 1 : Number(hunk.groups.count);
    for (let n = start; n < start + count; n += 1) files.get(current).push(n);
  }
  const untracked = git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (untracked.status !== 0)
    throw new TypeError(`git ls-files failed: ${untracked.stderr.trim()}`);
  for (const path of untracked.stdout.split('\0').filter(Boolean)) {
    const absolute = join(root, path);
    if (!lstatSync(absolute).isFile()) continue;
    const content = readFileSync(absolute, 'utf8');
    // A final line break ends the last line; it starts no line of its own.
    const count = content.split('\n').length - (content.endsWith('\n') ? 1 : 0);
    files.set(
      path,
      Array.from({ length: count }, (_, index) => index + 1),
    );
  }
  return new Map(
    [...files]
      .filter(([path, lines]) => lines.length && CODE.has(extname(path)))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

// The V8 coverage scripts of one directory (NODE_V8_COVERAGE output), keyed by repository path.
function coverageScripts(root, directory) {
  const scripts = new Map();
  const realRoot = realpathSync(root);
  for (const name of readdirSync(join(root, directory)).sort()) {
    if (!/^coverage-.*\.json$/u.test(name)) continue;
    let report;
    try {
      report = JSON.parse(readFileSync(join(root, directory, name), 'utf8'));
    } catch {
      continue;
    }
    for (const script of Array.isArray(report?.result) ? report.result : []) {
      if (typeof script?.url !== 'string' || !script.url.startsWith('file:')) continue;
      let path;
      try {
        path = relative(realRoot, realpathSync(fileURLToPath(script.url)));
      } catch {
        continue;
      }
      if (!path || path.startsWith('..')) continue;
      const ranges = (Array.isArray(script.functions) ? script.functions : []).flatMap((fn) =>
        Array.isArray(fn?.ranges) ? fn.ranges : [],
      );
      if (!scripts.has(path)) scripts.set(path, []);
      scripts.get(path).push(ranges);
    }
  }
  return scripts;
}

// The non-blank extent of each line as [from, to] UTF-16 offsets into the source (V8 coverage offsets), null for a
// blank line; index 0 is line 1.
export function lineExtents(source) {
  const extents = [];
  let start = 0;
  for (const body of source.split('\n')) {
    let first = 0;
    while (first < body.length && /\s/u.test(body[first])) first += 1;
    let last = body.length - 1;
    while (last >= first && /\s/u.test(body[last])) last -= 1;
    extents.push(first < body.length ? [start + first, start + last] : null);
    start += body.length + 1;
  }
  return extents;
}

// A line's count: the count of the innermost (shortest) range that holds every non-blank character of the line. Null
// for a blank line or a line past the end.
export function lineCount(extents, ranges, line) {
  const extent = extents[line - 1];
  if (!extent) return null;
  const [from, to] = extent;
  let best = null;
  for (const range of ranges) {
    if (!(range.startOffset <= from && to < range.endOffset)) continue;
    const width = range.endOffset - range.startOffset;
    if (best === null || width < best.width) best = { width, count: range.count };
  }
  return best === null ? 0 : best.count;
}

// The length of the source a run covered: V8 gives the script's own range, from offset 0 to the source end.
const scriptLength = (ranges) =>
  ranges.reduce(
    (length, range) => (range.startOffset === 0 ? Math.max(length, range.endOffset) : length),
    -1,
  );

const rangesOf = (lines) => {
  const out = [];
  for (const line of lines) {
    const last = out.at(-1);
    if (last && last[1] === line - 1) last[1] = line;
    else out.push([line, line]);
  }
  return out;
};

// Per changed code file: the changed lines covered by a record's run, the uncovered line ranges, and a file no run
// loaded ("unknown"). Without a coverage directory, or without a basis commit, the coverage is one "none" row.
export function changedLineCoverage(root, { basis, coverageDirs }) {
  const commit = basisCommit(root, basis);
  if (commit === null)
    return {
      provider: COVERAGE_PROVIDER,
      status: 'none',
      reason: 'the basis names no commit, so the changed lines are not known',
      files: [],
    };
  if (!coverageDirs.length)
    return {
      provider: COVERAGE_PROVIDER,
      basis: commit,
      status: 'none',
      reason: 'no runner record gives a coverageDir',
      files: [],
    };
  const loaded = new Map();
  for (const directory of coverageDirs)
    for (const [path, runs] of coverageScripts(root, directory)) {
      if (!loaded.has(path)) loaded.set(path, []);
      loaded.get(path).push(...runs);
    }
  const files = [];
  for (const [path, lines] of changedLines(root, commit)) {
    if (!PROVIDED.has(extname(path))) {
      files.push({ path, changed: lines.length, status: 'no-provider' });
      continue;
    }
    const runs = loaded.get(path);
    if (!runs) {
      files.push({ path, changed: lines.length, status: 'unknown' });
      continue;
    }
    const source = readFileSync(join(root, path), 'utf8');
    // A run of another version of the file (an earlier snapshot's output in the same directory) has a script range
    // of another length; its offsets would land on other lines, so it is left out and counted.
    const current = runs.filter((ranges) => scriptLength(ranges) === source.length);
    const stale = runs.length - current.length;
    if (!current.length) {
      files.push({ path, changed: lines.length, status: 'unknown', staleRuns: stale });
      continue;
    }
    const extents = lineExtents(source);
    const counted = lines
      .map((line) => ({
        line,
        counts: current.map((ranges) => lineCount(extents, ranges, line)),
      }))
      .filter(({ counts }) => counts.some((count) => count !== null));
    const uncovered = counted
      .filter(({ counts }) => !counts.some((count) => count > 0))
      .map(({ line }) => line);
    files.push({
      path,
      changed: counted.length,
      covered: counted.length - uncovered.length,
      uncovered: rangesOf(uncovered),
      status: 'measured',
      ...(stale ? { staleRuns: stale } : {}),
    });
  }
  return { provider: COVERAGE_PROVIDER, basis: commit, status: 'measured', files };
}

// The summary body (without the review id): every record with its outputs' fragments, the counts, the gaps and the
// changed-line coverage. `name` is the record name the runner file and the packet use.
export function evidenceSummary(root, { evidence, basis, name }) {
  const records = evidence.records.map((record, index) => ({
    index: index + 1,
    name: name(record),
    command: record.command,
    exit: record.exit,
    ...(record.purpose === 'red' ? { red: { expectedExit: record.expectedExit } } : {}),
    ...(record.carriedFrom === undefined ? {} : { carriedFrom: record.carriedFrom }),
    outputs: record.outputPaths.map((path) => outputRow(root, path)),
    ...(record.coverageDir === undefined ? {} : { coverageDir: record.coverageDir }),
  }));
  return {
    schema: SUMMARY_SCHEMA,
    runner: evidence.runner,
    counts: {
      records: records.length,
      exitNotZero: records.filter((record) => record.exit !== 0).length,
    },
    records,
    gaps: (evidence.gaps ?? []).map(({ check, reason, receiver, targets }) => ({
      check,
      reason,
      receiver,
      ...(targets === undefined ? {} : { targets }),
    })),
    coverage: changedLineCoverage(root, {
      basis,
      coverageDirs: [
        ...new Set(
          evidence.records
            .map((record) => record.coverageDir)
            .filter((directory) => directory !== undefined),
        ),
      ],
    }),
  };
}
