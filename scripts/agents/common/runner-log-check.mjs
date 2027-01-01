// Runner log check: each record of a runner evidence file must point at outputs that exist, `.log`/`.txt` outputs must
// start with the review header and their last `exit=<n>` line, when present, must match the record's exit, and
// backtick fragments in `observedResult` must appear on a result line of those logs. A log with several whole-line
// `exit=<n>` lines where an earlier one is not 0 while the record has exit 0 is `repeated-step-exit-hidden`: the last
// exit would hide a failed run of a repeated step. A search exit carries its command name (`rg exit=1`) and is not
// such a line. A rejected fragment's message says why and, when the log holds one, the fragment shape that would match
// (`suggestion`). A zero-hit search fragment (`rg exit=1`) without a positive control fragment (`control rg exit=0`)
// in the same record is the warning `absence-without-control`. A search command line the log keeps (`$ rg …`) and the
// search exit line after it (`rg exit=0`, `control rg exit=1 label=…`) give two more warnings: a pipe from the search
// into commands whose output stays in the log, an exit 0 and no result line between them is `pipe-exit-without-results`
// (without pipefail the exit is the pipe end's; `${PIPESTATUS[0]}` or `pipefail` on the line is the search's own), and
// an `rg` exit 1 whose paths name a directory under `.artifacts`, `.plans` or `.local-docs` without `--no-ignore`,
// `--no-ignore-vcs` or `-u` is `ignored-root-search` (rg keeps the ignore rules under a directory it is given; it
// searches a file it is given). A log without command lines, or a command line with a quote left open, gets neither.
// A line that says a tool failed (a checksum tool's `WARNING: <n> …`, a search exit above 1 such as `rg exit=2`) in a
// log of a record with exit 0 is the warning `failure-line-with-exit-0`: a runner that read `$?` too late writes 0.
// Warnings never change the exit.
// A row of the runner evidence top-level `gaps[]` whose `receiver` is none of the known values (evidence-summary
// `GAP_RECEIVERS`) is `gap-receiver-unknown`; the registration checks the other rules of a row.
// A record output that is an evidence-selector run plan (a JSON file whose top-level `schema` is
// `evidence-selector-run-plan/v1`) has each of its `gaps` rows compared with the runner evidence top-level `gaps[]`: a
// row without an evidence row of the same `check`, `reason` and `receiver` is `run-plan-gap-missing`. A row only the
// evidence has is a check the runner left out on its own, and evidence without a record pointing at a run plan is
// checked as before.
// A `ci` row of the evidence passes when the CI of this change runs its check. The rows of a run plan were compared with
// the CI's selection when the plan was made. Every other one names the CI plan targets that run its check (`targets`:
// `ci-targets-missing`), and each has to be in the CI target list that a record of this round points at (a JSON file whose
// `schema` is `evidence-selector-ci-targets/v1`: `ci-list-missing`, `ci-target-unknown`). The names alone are compared,
// not whether the target does what the `check` text says. A check with no row in the CI plan is not a `ci` row.
// A run plan and a CI target list are made for one commit (`head`). One a record of this round points at that was made at
// another commit than the HEAD of the repository is `evidence-of-another-commit`. Without a `head` in it, or without a HEAD
// to read, it is the warning `evidence-commit-unknown`. The commit alone is compared: a change that is not committed is
// not seen. Those of a carried record are of the commit of its round and are left to the carry rules below.
// A carried record (`carriedFrom`, the review id of the round that made its log) is taken only with a carry basis
// (`--carry-basis`, written by Claude review-run) that names that round (C1 `carry-basis-missing`), when that round's
// runner file holds the same record and its outputs are unchanged since (C2 `carried-record-mismatch`), its log starts
// with that round's header (C3 `carried-header-mismatch`), the round diff since that round is changed `.md` files only
// (C4 `carry-round-diff-not-docs`) and no tracked `scripts/` file names a changed document by path or file name (C5
// `carry-doc-referenced`). `--confirm <carry record>` compares the confirm runs of the carried records (`--evidence`)
// with them at the result unit: the same record name, this round's runner record rules, exit, the carried fragments and
// the test result lines (name lines with durations masked and the summary counts). Its reasons are
// `carry-confirm-missing: <record>` and `carry-confirm-mismatch: <record>`.
// Rules and usage: docs/development/agent-workflows/review-criteria/README.md
//
// Usage: node scripts/agents/common/runner-log-check.mjs --evidence <JSON> --header "<logHeader>" [--carry-basis <JSON>]
//          [--confirm <carry record JSON>] [--root <repo>] [--json]
// Exit 0 = no violation, 1 = violations, 2 = input error (missing option or file, positional argument, header without a
// trailing `sha256:<64 hex>`, evidence that is not JSON or has no records, a carry basis or carry record that is not
// one, missing root, unknown option). Input errors never count as a pass.
// Only the common record fields are read (`exit`, `outputPaths`, `observedResult`, optional `sourceDigest`, and for a
// carried record `command`, `label`, `environment`, `purpose`, `expectedExit`, `carriedFrom`); the full field format
// stays with each host's runner helper.

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { loadWorkspaceLayout } from '../../artifacts/workspace-layout.mjs';
import { CI_TARGETS_SCHEMA, RUN_PLAN_SCHEMA } from './evidence-selector.mjs';
import { GAP_FIELDS, GAP_RECEIVERS, isCiTargets } from './evidence-summary.mjs';
import { splitLines } from './plan-impact-blocks.mjs';

class InputError extends Error {}

export const HEADER = /^\S.* (?<digest>sha256:[0-9a-f]{64})$/u;
const EXIT_LINE = /^exit=(?<exit>-?\d+)$/u;
const TEXT_OUTPUT = /\.(?:log|txt)$/iu;
const JSON_OUTPUT = /\.json$/iu;
// `shasum -a 256` output lines and any line carrying a `sha256:` digest are not result lines.
const DIGEST_LINE = [/^[0-9a-f]{64} {2}\S/u, /sha256:[0-9a-f]{64}/u];
// Fragments must carry a label: digits, hex letters, punctuation and symbols alone (`41`, `208`, `57e3babd`) match
// too much by chance.
const UNLABELED = /^[0-9A-Fa-f\p{P}\p{S}]*$/u;
const TOKEN_CHAR = '[\\p{L}\\p{N}_.-]';
const USAGE =
  'usage: runner-log-check --evidence <JSON> --header "<logHeader>" [--carry-basis <JSON>] [--confirm <carry record JSON>] [--root <repo>] [--json]';
const CARRY_BASIS_SCHEMA = 'claude-review-carry-basis/v1';
const CARRY_SCHEMA = 'claude-review-carry/v1';
const REVIEW_ID = /^[a-z0-9]{8}-[a-f0-9]{8}$/u;
// A violation of a `ci` row shows this many CI target names at most.
const LISTED_TARGETS = 40;
export const recordName = (record) =>
  record.label === undefined ? record.command : `${record.command} (${record.label})`;
// The runner file fields (commandsActuallyRun) a carried record keeps from the round that made it.
const CARRIED_FIELDS = [
  'exit',
  'purpose',
  'expectedExit',
  'observedResult',
  'environment',
  'outputPaths',
];
// Test result lines of `node --test` output: a spec name line (`✔`, `✖`, `﹣`) or a TAP line (`ok`, `not ok`), and an
// `ℹ` summary count. Durations are masked; `ℹ duration_ms` is no count.
const DURATION = / \(\d+(?:\.\d+)?ms\)/gu;
const NAME_LINE = /^\s*(?:(?:✔|✖|﹣) .*|(?:ok|not ok) \d+ - .*)$/u;
const SUMMARY_LINE = /^ℹ (?:tests|suites|pass|fail|cancelled|skipped|todo) \d+$/u;
// A zero-hit search exit claims an absence; its positive control is the same kind of search where it must hit, written
// with `control` in front of its exit line.
const ABSENCE = /^(?:rg|grep|git grep) exit=1$/u;
const CONTROL = /^control (?:rg|grep|git grep) exit=0$/u;
// A search command line the runner logged (`$ rg …`) and the search exit line that ends its output (`rg exit=0`, with
// an optional word in front such as `control` and anything after). The lines between are its result lines.
const COMMAND_LINE = /^\$ (?<command>.*\S)\s*$/u;
const SEARCH_EXIT_LINE =
  /^(?:[a-z][\w-]* )??(?<tool>git grep|rg|grep) exit=(?<exit>-?\d+)(?:\s.*)?$/u;
// The search's own exit through a pipe: bash `${PIPESTATUS[0]}`, zsh `$pipestatus[1]` or `set -o pipefail`.
const OWN_PIPE_EXIT = /PIPESTATUS|pipestatus|pipefail/u;
const QUIET = new Set(['-q', '--quiet', '--silent']);
// The summary line of a checksum tool that could not read or did not match a file of its list.
const CHECKSUM_WARNING = /^(?:shasum|sha\d+sum|md5sum): WARNING: \d+ /u;
// The ignored workspace roots whose local records a runner searches: the layout manifest's review input roots (rg keeps
// the ignore rules under a directory it is given).
const IGNORED_ROOTS = new Set(
  loadWorkspaceLayout()
    .roots.filter((root) => root.reviewInput && root.tracking === 'ignored')
    .map((root) => root.path),
);
// ripgrep 15 options: those that take the next token as their value, the pattern options, and those that stop the
// ignore rules (`-u` once is `--no-ignore`).
const RG_VALUE_SHORT = new Set('efEmjgdtTABCMr');
const RG_VALUE_LONG = new Set(
  (
    'regexp file encoding max-count threads glob max-depth type type-not after-context before-context ' +
    'context max-columns replace pre pre-glob dfa-size-limit engine regex-size-limit iglob ignore-file ' +
    'max-filesize type-add type-clear color colors context-separator field-context-separator ' +
    'field-match-separator hostname-bin hyperlink-format path-separator sort sortr generate'
  )
    .split(' ')
    .map((name) => `--${name}`),
);
const RG_NO_IGNORE = new Set(['--no-ignore', '--no-ignore-vcs', '--unrestricted']);
const EMPHASIS = /^(\*\*|\*|__|_)(?<inner>.+)\1$/u;

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function escapeRegExp(text) {
  return text.replace(/[\\^$.*+?()[\]{}|/]/gu, '\\$&');
}

export function fragmentOnLine(fragment, line) {
  return new RegExp(
    `(?:^|(?!${TOKEN_CHAR}).)${escapeRegExp(fragment)}(?:$|(?!${TOKEN_CHAR}).)`,
    'u',
  ).test(line);
}

// Backtick fragments of a summary. An odd number of backticks cannot be split into fragments.
function fragments(summary) {
  const parts = summary.split('`');
  if (parts.length % 2 === 0)
    return {
      error: `unpaired backtick: backtick count ${parts.length - 1} is odd, so the summary cannot be split into fragments; each fragment is one pair of backticks around log text that holds no backtick`,
    };
  return { fragments: parts.filter((_, index) => index % 2 === 1) };
}

function readLog(root, path) {
  try {
    return splitLines(readFileSync(resolve(root, path), 'utf8'));
  } catch {
    return null;
  }
}

const isLabeled = (fragment) => fragment.trim() && !UNLABELED.test(fragment.replace(/\s/gu, ''));

// Whitespace and backticks split a line into the tokens a suggestion copies: a fragment cannot hold a backtick.
const TOKEN_SEPARATOR = /[\s`]+/u;

// The run of a line around [start, end) up to whitespace or a backtick: the token run a fragment should copy.
const tokenRun = (line, start, end) =>
  `${/[^\s`]*$/u.exec(line.slice(0, start))[0]}${line.slice(start, end)}${/^[^\s`]*/u.exec(line.slice(end))[0]}`;

// An unlabeled fragment that is a token on a result line: the token it is a token of when that token carries a label
// (`timeout=1` for `1`), else that token with the token printed before or after it when the pair carries one
// (`pass 41` for `41` in `ℹ pass 41`, `bad=0 ok=3` for `bad=0`). A token holding the fragment only inside a longer
// number (`141` for `41`) is not that token.
function labeledSuggestion(fragment, lines) {
  for (const line of lines) {
    if (!fragmentOnLine(fragment, line)) continue;
    const tokens = line.split(TOKEN_SEPARATOR).filter(Boolean);
    // A fragment holding whitespace is a token of no single token (at -1), and then neither slice is a pair.
    const at = tokens.findIndex((token) => fragmentOnLine(fragment, token));
    if (at >= 0 && isLabeled(tokens[at])) return tokens[at];
    for (const pair of [tokens.slice(at - 1, at + 1), tokens.slice(at, at + 2)]) {
      const candidate = pair.join(' ');
      if (pair.length === 2 && isLabeled(candidate) && fragmentOnLine(candidate, line))
        return candidate;
    }
  }
  return undefined;
}

// Why a labeled fragment matched no result line, and the fragment a result line holds instead.
function mismatch(fragment, resultLines, otherLines) {
  const emphasis = EMPHASIS.exec(fragment)?.groups.inner;
  if (emphasis && resultLines.some((line) => fragmentOnLine(emphasis, line)))
    return {
      detail: 'Markdown emphasis is not in the log: copy the result line text as printed',
      suggestion: emphasis,
    };
  // The whitespace-separated run around the fragment carries its label and is a token on that line.
  for (const line of resultLines) {
    const at = line.indexOf(fragment);
    if (at >= 0)
      return {
        detail:
          'fragment starts or ends inside a token (a letter, digit, _, . or - next to it, as `concat` in `x.concat(`): copy the whole whitespace-separated token run',
        suggestion: tokenRun(line, at, at + fragment.length),
      };
  }
  if (otherLines.some((line) => line.includes(fragment)))
    return {
      detail:
        'fragment is only on the header or a digest line (a shasum line or a line with a sha256: digest), which are not result lines',
    };
  return {
    detail:
      'fragment is not a token on a result line of the record logs: copy one whitespace-separated token run of a result line of this round as printed (a count copied from an earlier round no longer matches)',
  };
}

// The producing round of a carried record (C1) and its runner file record (C2), before its outputs are read.
function carriedRecordChecks(record, basis, add) {
  if (typeof record.carriedFrom !== 'string' || !REVIEW_ID.test(record.carriedFrom)) {
    add(
      'invalid-record',
      'carriedFrom must be the review id (8 base36, a dash, 8 hex) of the round that made the log',
    );
    return null;
  }
  const round = basis?.rounds?.[record.carriedFrom];
  if (!round || typeof round !== 'object') {
    add(
      'carry-basis-missing',
      basis
        ? `the carry basis has no round ${record.carriedFrom}`
        : 'a carried record needs --carry-basis (only Claude review-run writes one; Codex does not carry records)',
    );
    return null;
  }
  const name = typeof record.command === 'string' ? recordName(record) : undefined;
  const at = Array.isArray(round.commands) ? round.commands.indexOf(name) : -1;
  const produced = at >= 0 ? round.commandsActuallyRun?.[at] : undefined;
  if (!produced)
    add(
      'carried-record-mismatch',
      `the runner file of round ${record.carriedFrom} has no record ${JSON.stringify(name)}`,
    );
  else
    for (const field of CARRIED_FIELDS)
      if (!isDeepStrictEqual(record[field], produced[field]))
        add(
          'carried-record-mismatch',
          `${field} ${JSON.stringify(record[field])} is not ${JSON.stringify(produced[field])} in the runner file of round ${record.carriedFrom}`,
        );
  for (const path of Array.isArray(record.outputPaths) ? record.outputPaths : []) {
    const digests = round.outputDigests?.[path];
    if (!digests?.produced || digests.current !== digests.produced)
      add(
        'carried-record-mismatch',
        digests?.produced
          ? `the output changed after round ${record.carriedFrom}`
          : `round ${record.carriedFrom} bound no digest of this output`,
        { path },
      );
  }
  return round;
}

// C4 and C5 for one producing round: the round diff is changed `.md` files only, and no tracked `scripts/` file names
// one of them by path or file name. Checked once per round.
function roundDiffChecks(root, roundId, round) {
  const found = [];
  const diff = Array.isArray(round.roundDiff) ? round.roundDiff : null;
  const notDocs = diff
    ? diff.filter(
        (entry) =>
          typeof entry?.path !== 'string' ||
          !entry.path.endsWith('.md') ||
          entry.created !== false ||
          entry.deleted !== false,
      )
    : [];
  if (!diff || notDocs.length)
    found.push({
      kind: 'carry-round-diff-not-docs',
      detail: diff
        ? `the round diff since ${roundId} is not changed .md files only: ${notDocs
            .map(
              ({ path, created, deleted }) =>
                `${path}${created ? ' (new)' : deleted ? ' (removed)' : ''}`,
            )
            .join(', ')}`
        : `the carry basis has no round diff since ${roundId}`,
    });
  else
    for (const { path } of diff) {
      // The file name ends the path, so a line naming the path names the file name too: one search finds both.
      const search = spawnSync('git', ['grep', '-F', '-l', '-e', basename(path), '--', 'scripts'], {
        cwd: root,
        encoding: 'utf8',
      });
      if (search.status === 1) continue;
      found.push({
        kind: 'carry-doc-referenced',
        detail:
          search.status === 0
            ? `${path} is named by ${search.stdout.trim().split('\n').join(', ')}: a check reading it may change`
            : `${path}: git grep exit ${search.status ?? search.signal} while looking for scripts naming it`,
        path,
      });
    }
  return found;
}

function checkRecord(root, header, digest, record, index, basis) {
  const violations = [];
  const warnings = [];
  const add = (kind, detail, extra = {}) =>
    violations.push({ record: index, kind, ...extra, detail });
  const counts = { outputs: 0, fragments: 0, unverifiedSummaries: 0 };
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    add('invalid-record', 'record must be an object');
    return { violations, warnings, counts };
  }
  // A carried record keeps the log of its producing round: that round's header is its first line (C3).
  let expectedHeader = header;
  let headerKind = 'header-mismatch';
  let round = null;
  if (record.carriedFrom !== undefined) {
    round = carriedRecordChecks(record, basis, add);
    expectedHeader = typeof round?.header === 'string' ? round.header : null;
    headerKind = 'carried-header-mismatch';
  }
  const exitValid = Number.isInteger(record.exit);
  if (!exitValid) add('invalid-record', 'exit must be an integer');
  if (record.observedResult !== undefined && typeof record.observedResult !== 'string')
    add('invalid-record', 'observedResult must be a string');
  if (record.sourceDigest !== undefined && record.sourceDigest !== digest)
    add(
      'digest-mismatch',
      `sourceDigest ${record.sourceDigest} is not the header digest ${digest}`,
    );

  const resultLines = [];
  const otherLines = [];
  const outputs = record.outputPaths;
  if (!Array.isArray(outputs) || outputs.length === 0)
    add('missing-output', 'outputPaths must be a non-empty array');
  else
    for (const path of outputs) {
      counts.outputs += 1;
      if (typeof path !== 'string' || !isFile(resolve(root, path))) {
        add('output-missing', 'no such file', { path });
        continue;
      }
      if (!TEXT_OUTPUT.test(path)) continue;
      const lines = readLog(root, path);
      if (!lines) {
        add('output-missing', 'not readable as text', { path });
        continue;
      }
      if (expectedHeader !== null && lines[0] !== expectedHeader)
        add(
          headerKind,
          `first line is ${JSON.stringify(lines[0])}: the first line of every .log and .txt output is the ${round ? 'header of the round that made it' : '--header line'}; leave a list file without one out of outputPaths`,
          { path },
        );
      const exits = lines.flatMap((line, at) => {
        const exit = EXIT_LINE.exec(line.trim())?.groups.exit;
        return exit === undefined ? [] : [{ line: at + 1, exit: Number(exit) }];
      });
      const logged = exits.length ? exits.at(-1).exit : null;
      if (exitValid && logged !== null && logged !== record.exit)
        add('exit-mismatch', `log ends with exit=${logged}, record has exit ${record.exit}`, {
          path,
        });
      const hidden = exits.slice(0, -1).find(({ exit }) => exit !== 0);
      if (record.exit === 0 && hidden)
        add(
          'repeated-step-exit-hidden',
          `line ${hidden.line} is exit=${hidden.exit} but the record has exit 0: a whole-line exit= line is the end exit of one bundle; write a search exit with its command name (rg exit=1) or give each run its own record`,
          { path },
        );
      for (const [at, line] of lines.entries()) {
        if (at > 0 && !DIGEST_LINE.some((pattern) => pattern.test(line))) resultLines.push(line);
        else otherLines.push(line);
      }
      for (const found of [
        ...searchExitWarnings(lines),
        ...(record.exit === 0 ? failureLineWarnings(lines) : []),
      ])
        warnings.push({ record: index, path, ...found });
    }

  const summary = typeof record.observedResult === 'string' ? record.observedResult : '';
  if (!summary.includes('`')) {
    counts.unverifiedSummaries += 1;
    return { violations, warnings, counts, round };
  }
  const parsed = fragments(summary);
  if (parsed.error) {
    add('invalid-fragment', parsed.error);
    return { violations, warnings, counts, round };
  }
  for (const fragment of parsed.fragments) {
    if (!fragment.trim()) {
      add('invalid-fragment', 'empty fragment', { fragment });
      continue;
    }
    if (!isLabeled(fragment)) {
      const suggestion = labeledSuggestion(fragment, resultLines);
      add(
        'invalid-fragment',
        'digits, hex letters and punctuation alone (`41`, `#961`, `bad=0`) match by chance: copy the fragment with the label printed beside it on the log line',
        { fragment, ...(suggestion === undefined ? {} : { suggestion }) },
      );
      continue;
    }
    counts.fragments += 1;
    if (!resultLines.some((line) => fragmentOnLine(fragment, line))) {
      const { detail, suggestion } = mismatch(fragment, resultLines, otherLines);
      add('summary-mismatch', detail, {
        fragment,
        ...(suggestion === undefined ? {} : { suggestion }),
      });
    }
  }
  if (
    parsed.fragments.some((fragment) => ABSENCE.test(fragment)) &&
    !parsed.fragments.some((fragment) => CONTROL.test(fragment))
  )
    warnings.push({
      record: index,
      kind: 'absence-without-control',
      fragment: parsed.fragments.find((fragment) => ABSENCE.test(fragment)),
      detail:
        'a zero-hit search exit claims an absence: run the same search where it must hit (the revision before the change) in this record and quote its exit line as `control rg exit=0`',
    });
  return { violations, warnings, counts, round };
}

// The pipelines of a logged command line: each is a list of stages, each a list of words with quotes and backslashes
// taken off. `|` (and `|&`) splits stages; `;`, `&&`, `||` and `&` split pipelines; `>&` and `&>` stay redirections.
// A quote left open means the line is not shell text as run (a runner printed its arguments raw): null.
function shellPipelines(command) {
  const pipelines = [[[]]];
  let word = null;
  let quote = null;
  const end = () => {
    if (word !== null) pipelines.at(-1).at(-1).push(word);
    word = null;
  };
  for (let at = 0; at < command.length; at += 1) {
    const char = command[at];
    if (quote) {
      if (char === quote) quote = null;
      else if (char === '\\' && quote === '"' && at + 1 < command.length) word += command[++at];
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      word ??= '';
    } else if (char === '\\' && at + 1 < command.length) word = `${word ?? ''}${command[++at]}`;
    else if (/\s/u.test(char)) end();
    else if (
      char === '|' ||
      char === ';' ||
      (char === '&' && !/[<>]$/u.test(word ?? '') && command[at + 1] !== '>')
    ) {
      end();
      const next = command[at + 1];
      if (char === '|' && next !== '|') {
        if (next === '&') at += 1;
        pipelines.at(-1).push([]);
      } else {
        if (next === char) at += 1;
        pipelines.push([[]]);
      }
    } else word = `${word ?? ''}${char}`;
  }
  end();
  return quote ? null : pipelines;
}

// The command word of a stage: its first word after leading variable assignments (`LC_ALL=C rg`).
const ASSIGNMENT = /^[A-Za-z_]\w*=/u;
const commandWord = (stage) => stage.find((word) => !ASSIGNMENT.test(word));

// The search tool a stage runs (`rg`, `grep`, `git grep`) and its arguments.
function searchStage(stage) {
  let at = stage.findIndex((word) => !ASSIGNMENT.test(word));
  const name = at < 0 ? undefined : stage[at].split('/').at(-1);
  if (name === 'rg' || name === 'grep') return { tool: name, args: stage.slice(at + 1) };
  if (name !== 'git') return null;
  at += 1;
  while (at < stage.length && stage[at].startsWith('-'))
    at += ['-C', '-c'].includes(stage[at]) ? 2 : 1;
  return stage[at] === 'grep' ? { tool: 'git grep', args: stage.slice(at + 1) } : null;
}

// The paths an `rg` call searches and whether it keeps the ignore rules. Without `-e`/`-f` the first operand is the
// pattern.
function rgOperands(args) {
  const operands = [];
  let patternOption = false;
  let noIgnore = false;
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    if (arg === '--') {
      operands.push(...args.slice(at + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const name = arg.split('=')[0];
      if (name === '--regexp' || name === '--file') patternOption = true;
      if (RG_NO_IGNORE.has(name)) noIgnore = true;
      if (!arg.includes('=') && RG_VALUE_LONG.has(name)) at += 1;
    } else if (arg.length > 1 && arg.startsWith('-')) {
      for (let flag = 1; flag < arg.length; flag += 1) {
        if (arg[flag] === 'u') noIgnore = true;
        if (!RG_VALUE_SHORT.has(arg[flag])) continue;
        if (arg[flag] === 'e' || arg[flag] === 'f') patternOption = true;
        if (flag === arg.length - 1) at += 1;
        break;
      }
    } else operands.push(arg);
  }
  return { paths: patternOption ? operands : operands.slice(1), noIgnore };
}

// The ignored root a searched path is a directory under, or null. A path with a shell variable left in it cannot be
// read, and a last segment with an extension is a file: rg searches a file it is given even when it is ignored.
function ignoredRootOf(path) {
  if (path.includes('$')) return null;
  const segments = path.split('/').filter((segment) => segment && segment !== '.');
  const root = segments.find((segment) => IGNORED_ROOTS.has(segment));
  const last = segments.at(-1);
  if (!root || (!IGNORED_ROOTS.has(last) && /^[^.].*\.[A-Za-z0-9]+$/u.test(last))) return null;
  return root;
}

// A pipe the search's output went through to the log: every later stage starts with a command word (a stage such as
// `| 6~15줄 제외` is a note, not a command), and the last stage does not send its output to a file.
const COMMAND_WORD = /^[\w./+-]+$/u;
const STDOUT_REDIRECT = /^(?:1|&)?>/u;
function loggedPipe(pipeline) {
  return (
    pipeline.length > 1 &&
    pipeline.slice(1).every((stage) => COMMAND_WORD.test(commandWord(stage) ?? '')) &&
    !pipeline.at(-1).some((word) => STDOUT_REDIRECT.test(word))
  );
}

// Zero-hit claims a logged search command line shows false (warnings, KNU-CFG 14① goal 9): a piped search whose exit
// line says 0 with no result line (a line that is not blank) before it (the exit is the pipe end's), and an `rg` search of a directory under an
// ignored root without `--no-ignore` whose exit line says 1 (rg skips the ignored files under a directory it is given).
// A search exit line with no command line of the same tool since the last exit line is not judged.
export function searchExitWarnings(lines) {
  const warnings = [];
  let command = null;
  for (const [at, line] of lines.entries()) {
    const commandLine = COMMAND_LINE.exec(line);
    if (commandLine) {
      command = { line: at + 1, text: commandLine.groups.command, results: 0 };
      continue;
    }
    const exitLine = SEARCH_EXIT_LINE.exec(line);
    if (!exitLine && !EXIT_LINE.test(line.trim())) {
      // A blank line (an `echo` before the exit line) is not a result line.
      if (command && line.trim()) command.results += 1;
      continue;
    }
    const pending = command;
    command = null;
    if (!exitLine || !pending) continue;
    const { tool } = exitLine.groups;
    const exit = Number(exitLine.groups.exit);
    for (const pipeline of shellPipelines(pending.text) ?? []) {
      const search = searchStage(pipeline[0]);
      if (search?.tool !== tool) continue;
      const where = `line ${at + 1} \`${line}\` (command line ${pending.line})`;
      if (
        exit === 0 &&
        pending.results === 0 &&
        loggedPipe(pipeline) &&
        !OWN_PIPE_EXIT.test(pending.text) &&
        !search.args.some((arg) => QUIET.has(arg))
      )
        warnings.push({
          kind: 'pipe-exit-without-results',
          line: at + 1,
          detail: `${where} ends a piped ${tool} with no result line: without pipefail the exit is the pipe end's, not the search's; write the search's own exit (bash \`\${PIPESTATUS[0]}\`) and run it again`,
        });
      if (tool === 'rg' && exit === 1) {
        const { paths, noIgnore } = rgOperands(search.args);
        const ignored = noIgnore ? undefined : paths.find((path) => ignoredRootOf(path));
        if (ignored !== undefined)
          warnings.push({
            kind: 'ignored-root-search',
            line: at + 1,
            detail: `${where} searched ${ignored} under the ignored root ${ignoredRootOf(ignored)} without --no-ignore: rg skips ignored files under a directory it is given, so the zero hit is not a search; add --no-ignore and run it again`,
          });
      }
      break;
    }
  }
  return warnings;
}

// The lines of a log that say a tool failed. A search exit of 0 or 1 is a result; above 1 the search itself failed.
export function failureLineWarnings(lines) {
  return lines.flatMap((line, at) => {
    const exit = SEARCH_EXIT_LINE.exec(line)?.groups.exit;
    if (!CHECKSUM_WARNING.test(line) && !(Number(exit) > 1)) return [];
    return [
      {
        kind: 'failure-line-with-exit-0',
        line: at + 1,
        detail: `line ${at + 1} \`${line}\` says a tool failed but the record has exit 0: write the exit of the command itself (read \`$?\` right after it), or say in the log why the failure is expected`,
      },
    ];
  });
}

// The rows of the evidence gaps with their place. A row that is no object is left to the registration.
const gapRows = (evidence) =>
  (Array.isArray(evidence.gaps) ? evidence.gaps : []).flatMap((row, gap) =>
    row === null || typeof row !== 'object' ? [] : [{ row, gap }],
  );

// The gaps rows whose receiver is no known value.
function gapReceiverChecks(evidence) {
  return gapRows(evidence).flatMap(({ row, gap }) =>
    GAP_RECEIVERS.includes(row.receiver)
      ? []
      : [
          {
            gap,
            kind: 'gap-receiver-unknown',
            check: row.check,
            detail: `${row.check}: receiver ${JSON.stringify(row.receiver)} is not one of ${GAP_RECEIVERS.join(', ')}`,
          },
        ],
  );
}

// The JSON outputs of the records that have a schema, each file once.
function jsonOutputs(root, records, schema) {
  const found = [];
  const read = new Set();
  records.forEach((record, index) => {
    for (const path of Array.isArray(record?.outputPaths) ? record.outputPaths : []) {
      if (typeof path !== 'string' || !JSON_OUTPUT.test(path)) continue;
      const file = resolve(root, path);
      if (read.has(file)) continue;
      let value;
      try {
        value = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      if (value?.schema !== schema) continue;
      read.add(file);
      found.push({ record: index, path, value });
    }
  });
  return found;
}

// The records of this round: a carried one leaves its place, so the others keep the number they have in the evidence.
const ownRecords = (evidence) =>
  evidence.records.map((record) => (record?.carriedFrom === undefined ? record : null));

// The commit the repository is at, or null when there is none to read.
function headCommit(root) {
  const run = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], {
    encoding: 'utf8',
  });
  return run.status === 0 ? run.stdout.trim() : null;
}

// The files the evidence selector makes for one commit, with what a violation calls them.
const COMMIT_FILES = [
  [RUN_PLAN_SCHEMA, 'run plan'],
  [CI_TARGETS_SCHEMA, 'CI target list'],
];

// The run plans and CI target lists of this round that were made at another commit, or at one that cannot be told.
function commitChecks(root, evidence) {
  const violations = [];
  const warnings = [];
  const files = COMMIT_FILES.flatMap(([schema, name]) =>
    jsonOutputs(root, ownRecords(evidence), schema).map((file) => ({ ...file, name })),
  );
  if (!files.length) return { violations, warnings };
  const head = headCommit(root);
  for (const { record, path, value, name } of files) {
    const made = typeof value.head === 'string' && value.head ? value.head : null;
    if (made === null || head === null)
      warnings.push({
        record,
        kind: 'evidence-commit-unknown',
        path,
        detail: `${made === null ? `the ${name} does not name the commit it was made at (head)` : `the HEAD of ${root} cannot be read`}: whether it is the ${name} of this commit is not known`,
      });
    else if (made !== head)
      violations.push({
        record,
        kind: 'evidence-of-another-commit',
        path,
        detail: `the ${name} was made at ${made} and HEAD is ${head}: what it chose is for that commit, so make it again at this one`,
      });
  }
  return { violations, warnings };
}

// The gaps rows of the run plans the records point at.
export const runPlanGaps = (root, records) =>
  jsonOutputs(root, records, RUN_PLAN_SCHEMA).flatMap(({ record, path, value }) =>
    (Array.isArray(value.gaps) ? value.gaps : [])
      .filter((gap) => gap !== null && typeof gap === 'object')
      .map((gap) => ({ record, path, gap })),
  );

// Whether the evidence has a copy of a run plan gaps row.
const copiedIn = (rows) => (gap) =>
  rows.some(({ row }) => GAP_FIELDS.every((field) => row[field] === gap[field]));

// The run plan gaps rows the runner evidence top-level `gaps[]` lacks.
function runPlanGapChecks(root, evidence) {
  const copied = copiedIn(gapRows(evidence));
  return runPlanGaps(root, evidence.records)
    .filter(({ gap }) => !copied(gap))
    .map(({ record, path, gap }) => ({
      record,
      kind: 'run-plan-gap-missing',
      path,
      check: gap.check,
      detail: `${gap.check} (receiver ${gap.receiver}) is a gaps row of the run plan but not of the runner evidence top-level gaps[]: copy the run plan gaps rows as they are`,
    }));
}

// The names a `ci` row can choose from, those of the projects it named first.
function namesToChoose({ names, path }, wrong) {
  if (!names.length) return 'no target';
  const projects = new Set(wrong.map((name) => name.split(':')[0]));
  const near = (name) => projects.has(name.split(':')[0]);
  const ordered = [...names.filter(near), ...names.filter((name) => !near(name))];
  const rest = ordered.length - LISTED_TARGETS;
  return `${ordered.slice(0, LISTED_TARGETS).join(', ')}${rest > 0 ? ` and ${rest} more in ${path}` : ''}`;
}

// The `ci` gaps rows whose check the CI of this change is not known to run. A row about a check of a run plan is the
// comparison above's: the plan hands the check to the CI, or its row is missing and reported there.
export function ciGapChecks(root, evidence) {
  const rows = gapRows(evidence);
  const copied = copiedIn(rows);
  const planned = runPlanGaps(root, evidence.records);
  const inPlan = ({ check }) =>
    planned.some(({ gap }) => gap.check === check && (gap.receiver === 'ci' || !copied(gap)));
  // The run plans above are those of the carried records too: a round that carries one copies its rows. A CI target list
  // is the one of its commit, so a carried record's is left out. With more than one list a name has to be in each. A
  // change whose CI runs no target has a list without a name.
  const lists = jsonOutputs(root, ownRecords(evidence), CI_TARGETS_SCHEMA).filter(
    ({ value: { targets } }) => isCiTargets(targets) || isDeepStrictEqual(targets, []),
  );
  const list = lists.length
    ? {
        path: lists[0].path,
        names: lists[0].value.targets.filter((name) =>
          lists.every(({ value }) => value.targets.includes(name)),
        ),
      }
    : null;
  return rows.flatMap(({ row, gap }) => {
    if (row.receiver !== 'ci' || inPlan(row)) return [];
    const found = (kind, detail) => [
      { gap, kind, check: row.check, detail: `${row.check}: ${detail}` },
    ];
    const elsewhere = 'a check no CI plan row runs is post-merge or none, not ci';
    if (!isCiTargets(row.targets))
      return found(
        'ci-targets-missing',
        `a ci row names the CI plan targets that run its check (targets: ["<project>:<target>"])${list?.names.length ? `, from ${namesToChoose(list, [])}` : ''}; ${elsewhere}`,
      );
    if (!list)
      return found(
        'ci-list-missing',
        'no record of this round points at a CI target list to compare targets with: run evidence-selector ci-targets --base <commit> --out <file>.json and name the file in the outputPaths of its record',
      );
    const wrong = row.targets.filter((name) => !list.names.includes(name));
    return wrong.length
      ? found(
          'ci-target-unknown',
          `the CI plan of this change does not run ${wrong.join(', ')}; it runs ${namesToChoose(list, wrong)}; ${elsewhere}`,
        )
      : [];
  });
}

export function checkRunnerLog({ root, header, evidence, basis }) {
  const digest = HEADER.exec(header).groups.digest;
  const summary = {
    records: evidence.records.length,
    outputs: 0,
    fragments: 0,
    unverifiedSummaries: 0,
    violations: 0,
  };
  const violations = [];
  const warnings = [];
  const rounds = new Map();
  evidence.records.forEach((record, index) => {
    const checked = checkRecord(root, header, digest, record, index, basis);
    violations.push(...checked.violations);
    warnings.push(...checked.warnings);
    for (const [key, value] of Object.entries(checked.counts)) summary[key] += value;
    if (checked.round) {
      if (!rounds.has(record.carriedFrom))
        rounds.set(record.carriedFrom, roundDiffChecks(root, record.carriedFrom, checked.round));
      for (const found of rounds.get(record.carriedFrom))
        violations.push({ record: index, ...found });
    }
  });
  const commits = commitChecks(root, evidence);
  warnings.push(...commits.warnings);
  violations.push(
    ...commits.violations,
    ...runPlanGapChecks(root, evidence),
    ...gapReceiverChecks(evidence),
    ...ciGapChecks(root, evidence),
  );
  summary.violations = violations.length;
  return { summary, violations, warnings };
}

// The result unit of a record's text outputs: its result lines, the test name lines with durations masked (a multiset,
// sorted) and the summary counts (sorted). Null when an output is missing or unreadable.
function resultUnit(root, outputPaths) {
  const lines = [];
  for (const path of Array.isArray(outputPaths) ? outputPaths : []) {
    if (typeof path !== 'string' || !TEXT_OUTPUT.test(path)) continue;
    const read = readLog(root, path);
    if (!read) return null;
    lines.push(
      ...read.slice(1).filter((line) => !DIGEST_LINE.some((pattern) => pattern.test(line))),
    );
  }
  // The default sort compares strings by UTF-16 code units, as `<` does.
  const sorted = (values) => values.sort();
  return {
    lines,
    names: sorted(
      lines.filter((line) => NAME_LINE.test(line)).map((line) => line.replace(DURATION, '').trim()),
    ),
    summary: sorted(
      lines.filter((line) => SUMMARY_LINE.test(line.trim())).map((line) => line.trim()),
    ),
  };
}

// What a violation is about: a record, or a row of the evidence gaps.
const place = ({ record, gap }) => (gap === undefined ? `record ${record}` : `gaps[${gap}]`);

// The confirm runs (this round's records) against the carried records of the carry record, at the result unit.
export function confirmCarry({ root, header, evidence, carry }) {
  const result = checkRunnerLog({ root, header, evidence });
  const reasons = new Set();
  const names = evidence.records.map((record) =>
    record && typeof record.command === 'string' ? recordName(record) : undefined,
  );
  for (const violation of result.violations)
    reasons.add(`carry-confirm-mismatch: ${names[violation.record] ?? place(violation)}`);
  for (const carried of carry.records) {
    const at = names.indexOf(carried.recordName);
    if (at < 0) {
      reasons.add(`carry-confirm-missing: ${carried.recordName}`);
      continue;
    }
    const confirm = evidence.records[at];
    const mismatch = () => reasons.add(`carry-confirm-mismatch: ${carried.recordName}`);
    if (confirm.exit !== carried.exit) mismatch();
    const before = resultUnit(root, carried.outputPaths);
    const after = resultUnit(root, confirm.outputPaths);
    if (!before || !after) {
      mismatch();
      continue;
    }
    const parsed = fragments(
      typeof carried.observedResult === 'string' ? carried.observedResult : '',
    );
    if (
      parsed.error ||
      !(parsed.fragments ?? []).every((fragment) =>
        after.lines.some((line) => fragmentOnLine(fragment, line)),
      )
    )
      mismatch();
    if (
      !isDeepStrictEqual(before.names, after.names) ||
      !isDeepStrictEqual(before.summary, after.summary)
    )
      mismatch();
  }
  return { ...result, reasons: [...reasons] };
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

function parseOptions(argv) {
  try {
    return parseArgs({
      args: argv,
      options: {
        evidence: { type: 'string' },
        header: { type: 'string' },
        'carry-basis': { type: 'string' },
        confirm: { type: 'string' },
        root: { type: 'string' },
        json: { type: 'boolean' },
      },
    }).values;
  } catch (error) {
    throw new InputError(`${error.message}\n${USAGE}`);
  }
}

function readEvidence(path) {
  let evidence;
  try {
    evidence = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
  if (!Array.isArray(evidence?.records) || evidence.records.length === 0)
    throw new InputError(`${path}: records must be a non-empty array`);
  return evidence;
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new InputError(`${path}: ${error.message}`);
  }
}

function readCarryBasis(path) {
  const basis = readJson(path);
  if (basis?.schema !== CARRY_BASIS_SCHEMA || !basis.rounds || typeof basis.rounds !== 'object')
    throw new InputError(`${path}: a carry basis is { schema: ${CARRY_BASIS_SCHEMA}, rounds: {} }`);
  return basis;
}

function readCarry(path) {
  const carry = readJson(path);
  if (
    carry?.schema !== CARRY_SCHEMA ||
    !Array.isArray(carry.records) ||
    carry.records.length === 0 ||
    !carry.records.every((record) => typeof record?.recordName === 'string')
  )
    throw new InputError(
      `${path}: a carry record is { schema: ${CARRY_SCHEMA}, records: [{ recordName, ... }] }`,
    );
  return carry;
}

function format(result) {
  const lines = result.violations.map(
    ({ record, gap, kind, path, fragment, detail, suggestion }) =>
      `${place({ record, gap })}\t${kind}\t${path ?? (fragment === undefined ? '' : `\`${fragment}\``)}\t${detail}${suggestion === undefined ? '' : `; use \`${suggestion}\``}`,
  );
  for (const { record, kind, path, line, fragment, detail } of result.warnings) {
    const at = line === undefined ? path : `${path}:${line}`;
    lines.push(
      `record ${record}\twarning ${kind}\t${path === undefined ? `\`${fragment}\`` : at}\t${detail}`,
    );
  }
  for (const reason of result.reasons ?? []) lines.push(`reason\t${reason}`);
  lines.push(
    Object.entries(result.summary)
      .map(([key, value]) => `${key} ${value}`)
      .join(' '),
  );
  return lines.join('\n');
}

export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const values = parseOptions(argv);
    if (!values.evidence || !values.header) throw new InputError(USAGE);
    if (!HEADER.test(values.header))
      throw new InputError(
        '--header must be `<text> sha256:<64 lowercase hex>` (the digest is the last token): give the logHeader value as it is, the line every log of the round starts with',
      );
    let root;
    try {
      root = realpathSync(values.root ? resolve(cwd, values.root) : gitRoot(cwd));
    } catch (caught) {
      if (caught instanceof InputError) throw caught;
      throw new InputError(`${values.root}: no such directory`);
    }
    const evidence = readEvidence(resolve(cwd, values.evidence));
    if (values.confirm) {
      const carry = readCarry(resolve(cwd, values.confirm));
      const result = confirmCarry({ root, header: values.header, evidence, carry });
      log(values.json ? JSON.stringify({ root, ...result }, null, 2) : format(result));
      return result.reasons.length ? 1 : 0;
    }
    const basis = values['carry-basis']
      ? readCarryBasis(resolve(cwd, values['carry-basis']))
      : undefined;
    const result = checkRunnerLog({ root, header: values.header, evidence, basis });
    log(values.json ? JSON.stringify({ root, ...result }, null, 2) : format(result));
    return result.violations.length ? 1 : 0;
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
