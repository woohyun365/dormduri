// Prototype probe: applies the deletions and moves a plan proposes to an isolated copy and reports what they break. Two
// copies are made of the current tree (uncommitted changes and untracked files included, see mutation-harness.mjs): the
// changes are applied together to one of them, every suite runs in both and the results are compared, and the changed
// copy is searched for the links, anchors and names that still point at a path the changes took away. The original tree
// is only read. The index of each copy is the one of the original tree, with the changes in the changed copy as `git mv`
// and `git rm` leave them, so a suite that lists files with `git ls-files` sees what a commit would hold.
// Rules and usage: docs/development/agent-workflows/plan-authoring/core.md
//
// Usage: node scripts/htyc.mjs common:prototype-probe --spec <JSON> --out <new or empty directory>
//        [--link-node-modules] [--root <repo>]   (-h, --help: the usage and where the spec is described, exit 0)
// Spec: { changes: [{ delete: path, words?: [text] } | { move: path, to: path, words?: [text] }],
//         suites: [{ id, command: [argv], tests?: false }], timeoutSeconds?: 300 }
// A path is a file or a directory of the copy. `words` are the names to look for; without it a deleted or renamed file
// is looked for by its name without the extension, a directory or a file that keeps its name by its old path. A word that
// neither a line nor a path had before the changes is `unseen`: finding none of it says nothing, so it is no clean result.
// `tests: false` says that the command runs no test, such as a guard script or a type check: when neither run has a test
// count, their exits alone are compared. It is not for a suite whose tests are not counted or not found.
// A suite is one test runner: give each runner a suite of its own.
// With --link-node-modules what a suite itself writes into the packages, such as a cache, reaches the original.
//
// A link is one of a Markdown document (`.md`) as markdown-links.mjs reads it, inline or by reference, an image, or the
// `src` or `href` of an HTML tag. A relative path anywhere else, such as an import, is found by a word or by a suite only.
//
// Output: `<id>.before.log` and `<id>.after.log` per suite and, at the end, `probe.json`; a directory without it holds a
// run that did not finish. Exit 0 = every suite is the same, no such link, anchor or name is left and no word is unseen,
// 1 = one of these does not hold, 2 = input error (missing or invalid spec, unknown option, a path the copy does not have,
// a destination that is taken, an `--out` with content, a workspace package together with --link-node-modules).
//
// Status per suite: same (no new failure and no test less), broken (a test fails that did not fail before, or the
// command fails and did not before), fewer (no new failure, but fewer tests ran or passed: the test went with its file,
// or the command no longer finds a file that moved), unclear (a run passed the time limit, both runs failed and one
// names no failing test, a run has no test count that is read or has results its count leaves out, or no test passed in
// the first run, so that a break would not show). The counts that are read are those of the spec reporter of node and of
// the default reporter of Vitest. Without one a test that went would not show, so only a suite with `tests: false` can
// do without, and only when neither run has a count.
// Results the count leaves out make a suite unclear with `tests: false` too. They are known by a mark in the output:
// TAP, junit, Playwright, a Vitest run that found no file or wrote its report to one, or a summary of Vitest beside
// another summary. Lines of dots are taken for the dot reporter only without `tests: false`, because a guard script
// prints them too. So a test that went still does not show when `tests: false` is given to a suite of the dot reporter,
// or when the results have no known mark: lcov of node, JSON of Playwright, or nothing at all (a quiet reporter, a
// Playwright run that selected no test).
// A failing test is known by its file and title, a moved file by its new path. The node test runner counts a file in
// which a name pattern selects no test, or that has none, as one test that passed, under the name of the file. When only
// such files passed in the first run the suite is unclear too; when some of those that passed are, `notice` says how
// many and the status stays. A title is taken for a file when it is the path of a file of the copy from any directory,
// because a suite can run the tests in one, so a test titled exactly like such a path (`a/b.mjs`, `b.mjs`) counts as a
// file.

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, posix, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';

import { logResults } from './evidence-summary.mjs';
import { links, prose } from './markdown-links.mjs';
import {
  DEFAULT_TIMEOUT_SECONDS,
  git,
  gitRoot,
  InputError,
  isObject,
  isolate,
  isText,
  LINKED_ENVIRONMENT,
  linkNodeModules,
  onInterrupt,
  readSpec,
  repositoryPath,
  runCommand,
  tail,
  timeoutDetail,
  WORKSPACE_PACKAGES,
} from './mutation-harness.mjs';
import { splitLines } from './plan-impact-blocks.mjs';

export const PROBE_SCHEMA = 'prototype-probe/v1';
const RESULT = 'probe.json';
const SPEC_KEYS = ['changes', 'suites', 'timeoutSeconds'];
const CHANGE_KEYS = { delete: ['delete', 'words'], move: ['move', 'to', 'words'] };
const SUITE_KEYS = ['id', 'command', 'tests'];
// The suite name is the name of its logs.
const SUITE_ID = /^[A-Za-z0-9][\w.-]*$/u;
const LISTED = 50;

const contains = (directory, path) => path === directory || path.startsWith(`${directory}/`);

export function validateProbe(spec, { linkNodeModules: link = false } = {}) {
  const fail = (message) => {
    throw new InputError(`spec: ${message}`);
  };
  const known = (value, keys, name) => {
    for (const key of Object.keys(value))
      if (!keys.includes(key)) fail(`${name}unknown key ${key}`);
  };
  if (!isObject(spec)) fail('must be a JSON object');
  known(spec, SPEC_KEYS, '');
  const timeoutSeconds = spec.timeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  if (typeof timeoutSeconds !== 'number' || !Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0)
    fail('timeoutSeconds must be a positive number');
  for (const key of ['changes', 'suites'])
    if (!Array.isArray(spec[key]) || !spec[key].length) fail(`${key} must be a non-empty array`);

  const changes = spec.changes.map((change, index) => {
    const name = `change ${index}`;
    if (!isObject(change)) fail(`${name} must be an object`);
    const kinds = Object.keys(CHANGE_KEYS).filter((kind) => kind in change);
    if (kinds.length !== 1 || 'to' in change !== (kinds[0] === 'move'))
      fail(`${name} is { delete, words? } or { move, to, words? }`);
    const [kind] = kinds;
    known(change, CHANGE_KEYS[kind], `${name}: `);
    const pathOf = (key) => {
      const path = repositoryPath(change[key])?.replace(/\/$/u, '');
      if (!path || path.split('/').some((part) => part.toLowerCase() === '.git'))
        fail(`${name}: ${key} must be a path inside the repository`);
      if (link && contains(WORKSPACE_PACKAGES.slice(0, -1), path.toLowerCase()))
        fail(
          `${name}: ${path} is a workspace package; --link-node-modules would make the suites read the original checkout`,
        );
      return path;
    };
    const { words } = change;
    if (words !== undefined && (!Array.isArray(words) || !words.length || !words.every(isText)))
      fail(`${name}: words must be a non-empty array of strings`);
    return { kind, from: pathOf(kind), to: kind === 'move' ? pathOf('to') : null, words };
  });
  changes.forEach(({ from }, index) => {
    const other = changes.find(
      (change, at) => at !== index && (contains(change.from, from) || contains(from, change.from)),
    );
    if (other) fail(`changes overlap: ${other.from} and ${from}`);
  });

  const ids = new Set();
  const suites = spec.suites.map((suite, index) => {
    if (!isObject(suite)) fail(`suite ${index} must be an object`);
    known(suite, SUITE_KEYS, `suite ${index}: `);
    const { id, command } = suite;
    if (!isText(id) || !SUITE_ID.test(id) || ids.has(id.toLowerCase()))
      fail(`suite ${index}: id must be a unique name of letters, digits, \`.\`, \`_\` and \`-\``);
    ids.add(id.toLowerCase());
    if (!Array.isArray(command) || !command.length || !command.every(isText))
      fail(`suite ${index}: command must be a non-empty array of strings`);
    if (!('tests' in suite)) return { id, command };
    if (suite.tests !== false) fail(`suite ${index}: tests must be false or left out`);
    return { id, command, tests: false };
  });
  return { changes, suites, timeoutMs: timeoutSeconds * 1000 };
}

// The tracked files and the untracked ones that are not ignored, as they are in the copy (links included).
function filesOf(copy) {
  return git(copy, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter((path) => path && lstatSync(resolve(copy, path), { throwIfNoEntry: false }));
}

// Whether a path is one of the files or a directory that holds one; the root always is.
function tree(files) {
  const paths = new Set(['']);
  for (const file of files)
    for (let path = file; path !== '.' && !paths.has(path); path = posix.dirname(path))
      paths.add(path);
  return paths;
}

// Where every file is after the changes: old path -> new path, null for a deleted one.
function placesAfter(files, changes) {
  const places = new Map(files.map((path) => [path, path]));
  const counts = changes.map(({ from, to }) => {
    const own = files.filter((path) => contains(from, path));
    if (!own.length) throw new InputError(`no file of the copy: ${from}`);
    for (const path of own) places.set(path, to === null ? null : to + path.slice(from.length));
    return own.length;
  });
  const taken = tree(files.filter((path) => places.get(path) === path));
  const fileAt = new Set(files.filter((path) => places.get(path) === path));
  for (const { from, to } of changes) {
    if (to === null) continue;
    if (taken.has(to)) throw new InputError(`cannot move ${from}: ${to} is already there`);
    for (let path = posix.dirname(to); path !== '.'; path = posix.dirname(path))
      if (fileAt.has(path)) throw new InputError(`cannot move ${from}: ${path} is a file`);
    for (const [path, place] of places)
      if (contains(from, path)) {
        fileAt.add(place);
        tree([place]).forEach((one) => taken.add(one));
      }
  }
  return { places, counts };
}

// A linked node_modules leads to the original checkout, which is never written.
function assertInside(copy, from, to) {
  let parent = dirname(resolve(copy, to));
  while (!existsSync(parent)) parent = dirname(parent);
  if (relative(realpathSync(copy), realpathSync(parent)).split('/')[0] === '..')
    throw new InputError(`cannot move ${from}: ${to} is outside the copy`);
}

// Every source leaves its place before any destination is filled, so a move can take a name another one frees.
function applyChanges(copy, changes) {
  const moved = [];
  for (const { from, to } of changes) if (to !== null) assertInside(copy, from, to);
  for (const [index, { from, to }] of changes.entries()) {
    if (to === null) {
      rmSync(resolve(copy, from), { recursive: true });
      continue;
    }
    const held = resolve(dirname(copy), `moved-${index}`);
    renameSync(resolve(copy, from), held);
    moved.push([held, to]);
  }
  for (const [held, to] of moved) {
    mkdirSync(dirname(resolve(copy, to)), { recursive: true });
    renameSync(held, resolve(copy, to));
  }
}

// Gives a copy the index of the original with every entry at its place after the changes, one whose file is gone from the
// working tree too. No object is written: an entry keeps the content the original index has for it. The refresh reads the
// files, so that a suite finds an unchanged one unchanged; it ends with exit 1 when some are not.
function setIndex(root, copy, changes) {
  const entries = git(root, ['ls-files', '--stage', '-z'], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\0')
    .filter(Boolean)
    .flatMap((entry) => {
      const at = entry.indexOf('\t') + 1;
      const path = entry.slice(at);
      const change = changes.find(({ from }) => contains(from, path));
      if (!change) return [`${entry}\0`];
      return change.to === null
        ? []
        : [`${entry.slice(0, at)}${change.to}${path.slice(change.from.length)}\0`];
    });
  git(copy, ['read-tree', '--empty']);
  git(copy, ['update-index', '-z', '--index-info'], { input: entries.join('') });
  try {
    git(copy, ['update-index', '-q', '--refresh']);
  } catch {}
}

function wordsOf({ from, to, words }, files) {
  if (words) return words;
  const { base, name } = posix.parse(from);
  return files.includes(from) && (to === null || posix.basename(to) !== base) ? [name] : [from];
}

// A name ends where no ASCII letter, digit, `_` or `-` goes on; a Korean particle after it is no part of the name.
function wordPattern(word) {
  const edge = /[\w-]/u;
  return new RegExp(
    `${edge.test(word[0]) ? '(?<![\\w-])' : ''}${RegExp.escape(word)}${edge.test(word.at(-1)) ? '(?![\\w-])' : ''}`,
    'u',
  );
}

const IMAGE = /!\[([^\]]*)\]\(\s*([^\s)]+)[^)]*\)/gu;
const HTML_TARGET =
  /<[a-z][^>]*?\s(?:src|href)\s*=\s*(?:"([^">]+)"|'([^'>]+)'|([^\s"'>]+))[^>]*>/giu;
// A target between `<` and `>`, in an inline link or in a definition, may hold a space.
const POINTED = /(\]\(\s*|^\s*\[[^\]]+\]:\s*)<([^<>\n]+)>/gmu;
// A target as `links` reads it, up to a space or a parenthesis.
const escaped = (target) =>
  target.trim().replace(/[ ()]/gu, (c) => `%${c.charCodeAt(0).toString(16)}`);
// Every link of a Markdown text outside code: those `links` reads, a link around an image among them, then the images and
// the HTML targets, which it leaves out.
function allLinks(root, path, source) {
  const text = prose(source)
    .replace(/`+[^`\n]*`+/gu, '')
    .replace(POINTED, (_, start, target) => `${start}${escaped(target)}`);
  const others = [
    ...[...text.matchAll(IMAGE)].map((match) => match[2]),
    ...[...text.matchAll(HTML_TARGET)].map((match) => escaped(match[1] ?? match[2] ?? match[3])),
  ];
  return [
    ...links(root, path, text.replace(IMAGE, '$1')),
    ...links(root, path, others.map((target) => `[.](${target})`).join('\n')),
  ];
}

// The lines of a file of the copy; none for a link or a binary file.
function linesOf(copy, path) {
  if (!lstatSync(resolve(copy, path)).isFile()) return [];
  const bytes = readFileSync(resolve(copy, path));
  return bytes.includes(0) ? [] : splitLines(bytes.toString('utf8'));
}

// The words neither a line nor a path of the copy has: the search for them can find nothing.
function unseenWords(copy, files, words) {
  const left = new Map(words.map((word) => [word, wordPattern(word)]));
  for (const path of files) {
    if (!left.size) break;
    const lines = [path, ...linesOf(copy, path)];
    for (const [word, pattern] of left)
      if (lines.some((line) => pattern.test(line))) left.delete(word);
  }
  return [...left.keys()];
}

// The lines of the changed copy that still name a removed path: a Markdown link to it (an anchor when it has a
// fragment) or one of the words. A link is read from the place its document has now and, when nothing is there, from the
// place it had, because a moved document keeps its old relative links.
function whatIsLeft(copy, places, words) {
  const before = tree(places.keys());
  const after = tree([...places.values()].filter((path) => path !== null));
  const removed = (path) => before.has(path) && !after.has(path);
  const patterns = [...new Set(words)].map((word) => [word, wordPattern(word)]);
  const rows = [];
  for (const [old, path] of places) {
    if (path === null) continue;
    const lines = linesOf(copy, path);
    lines.forEach((line, index) => {
      for (const [word, pattern] of patterns)
        if (pattern.test(line)) rows.push({ kind: 'word', path, line: index + 1, target: word });
    });
    if (!path.endsWith('.md')) continue;
    const pointers = (source) => {
      const then = old === path ? [] : allLinks(copy, old, source);
      return allLinks(copy, path, source).flatMap((now, index) => {
        if (after.has(now.path)) return [];
        const target = [now, then[index]].find((link) => link && removed(link.path));
        return target ? [{ kind: target.fragment ? 'anchor' : 'link', target }] : [];
      });
    };
    if (!pointers(lines.join('\n')).length) continue;
    // The line of a link is the first one that completes it.
    const seen = new Map();
    lines.forEach((_, index) => {
      const counts = new Map();
      for (const { kind, target } of pointers(lines.slice(0, index + 1).join('\n'))) {
        const name = target.fragment ? `${target.path}#${target.fragment}` : target.path;
        counts.set(name, (counts.get(name) ?? 0) + 1);
        if (counts.get(name) <= (seen.get(name) ?? 0)) continue;
        seen.set(name, counts.get(name));
        rows.push({ kind, path, line: index + 1, target: name });
      }
    });
  }
  const order = ['link', 'anchor', 'word'];
  const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.sort(
    (a, b) =>
      order.indexOf(a.kind) - order.indexOf(b.kind) ||
      byText(a.path, b.path) ||
      a.line - b.line ||
      byText(a.target, b.target),
  );
}

// The top-level result lines of the node test reporter: a test that passed, and the first line of a suite, which ends with
// a line like that of a test but counts as none.
const PASSED = /^✔ (?<title>.+) \([\d.]+ms\)$/u;
const SUITE_START = /^▶ (?<title>.+)$/u;
// The names the reporter can give a file: its path from the directory the tests ran in, the root or one that holds the file.
// From a directory that does not hold it the path starts with `../`, and what follows is one of these.
const namesOf = (files) =>
  new Set(
    files.flatMap((path) => {
      const parts = path.split('/');
      return parts.map((_, index) => parts.slice(index).join('/'));
    }),
  );
const ABOVE = /^(?:\.\.\/)+/u;
// How many of the tests that passed are files in which no test ran.
function passedFiles(text, names) {
  const lines = splitLines(stripVTControlCharacters(text));
  const titles = (pattern) => lines.flatMap((line) => pattern.exec(line)?.groups.title ?? []);
  const suites = new Set(titles(SUITE_START));
  return titles(PASSED).filter((title) => names.has(title.replace(ABOVE, '')) && !suites.has(title))
    .length;
}

// The marks of test results that the count of a run leaves out. `guard`: a command that runs no test can print it too.
const MARKS = [
  { name: 'TAP', line: /^TAP version \d+$/u },
  { name: 'junit', line: /^<testsuites\b/u },
  { name: 'Playwright', line: /^Running \d+ tests? using \d+ workers?(?:,|$)/u },
  { name: 'Playwright', line: /^ +\d+ passed \(\d[\d.]*(?:ms|[smh])\)$/u },
  { name: 'Vitest without a test file', line: /^No test files found, exiting with code \d+$/u },
  { name: 'a Vitest report in a file', line: /^(?:JUNIT|JSON|blob) report written to \S/u },
  { name: 'dot', line: /^[.X]+$/u, guard: true },
];
// As logResults finds them, indented too: the last line of Vitest is its count, and any count of node goes before it.
const NODE_SUMMARY = /^\s*ℹ tests \d+\s*$/u;
const VITEST_SUMMARY = /^\s*Tests {2}\S/u;
function marksOf(text) {
  const lines = splitLines(stripVTControlCharacters(text));
  const count = (pattern) => lines.filter((line) => pattern.test(line)).length;
  const found = MARKS.filter(({ line }) => count(line));
  const summaries = count(VITEST_SUMMARY);
  if (summaries > 1 || (summaries && count(NODE_SUMMARY)))
    found.push({ name: 'more than one test runner' });
  return found;
}

// One run of a suite with its log. The copy's own path is taken out of what is compared: the two copies differ in it.
async function runSuite(copy, { id, command }, moment, { timeoutMs, environment, out, names }) {
  const run = await runCommand(command, copy, timeoutMs, environment);
  writeFileSync(resolve(out, `${id}.${moment}.log`), run.output);
  const text = [realpathSync(copy), copy].reduce(
    (output, path) => output.replaceAll(`${path}/`, ''),
    run.output,
  );
  const {
    failed = [],
    failedListed: _listed,
    ...counts
  } = logResults(text, {
    failedLimit: Infinity,
  });
  return { ...run, counts, failed, files: passedFiles(text, names), uncounted: marksOf(text) };
}

function compareRuns(before, after, places) {
  const placeOf = (path) => places.get(path) ?? path;
  const known = new Map();
  const key = ({ file, name }) => JSON.stringify([file, name]);
  for (const { file, name } of before.failed) {
    const now = key({ file: placeOf(file), name: placeOf(name) });
    known.set(now, (known.get(now) ?? 0) + 1);
  }
  const newFailures = after.failed.filter((failure) => {
    const left = known.get(key(failure)) ?? 0;
    known.set(key(failure), left - 1);
    return left <= 0;
  });
  return newFailures;
}

// Why a file counts as a test that passed.
const NO_TEST_RAN =
  'in which no test ran (a name pattern that selects none, or a file without a test)';
// The files among the tests that passed in the first run, when tests passed too.
const filesNotice = ({ counts, files }) =>
  files > 0 && files < counts.pass
    ? {
        notice: `before: ${files} of the ${counts.pass} that passed ${files === 1 ? 'is a file' : 'are files'} ${NO_TEST_RAN}`,
      }
    : {};

const READABLE = 'the spec reporter of node or the default reporter of Vitest';
// Which results of tests the counts leave out and how to have them read, or null when no output has a mark of any.
function leftOut(before, after, tests) {
  const said = Object.entries({ before, after }).flatMap(([moment, { uncounted }]) => {
    const names = uncounted.filter(({ guard }) => !guard || tests !== false);
    return names.length
      ? `${moment}: ${[...new Set(names.map(({ name }) => name))].join(', ')}`
      : [];
  });
  return said.length
    ? `${said.join('; ')}: results of tests that no count read here has, so a test that went would not show; give each runner a suite of its own with ${READABLE} and with files or a pattern that select a test, and compare by hand what Playwright ran`
    : null;
}

// Why a run without a test count that is read decides nothing, or null when both have one or the suite runs no test.
function withoutCount(before, after, tests) {
  const runs = Object.entries({ before, after }).filter(
    ([, run]) => typeof run.counts.tests !== 'number',
  );
  if (!runs.length || (runs.length === 2 && tests === false)) return null;
  const moments = runs.map(([moment]) => moment).join(' and ');
  // A count in the other run shows that the command runs tests.
  const field = runs.length === 2 ? ', or give the suite "tests": false when it runs no test' : '';
  return `${moments}: the output has no test count that is read, so a test that went would not show; use ${READABLE}${field}`;
}

function judge(before, after, places, { timeoutMs, tests }) {
  const late = Object.entries({ before, after }).filter(([, run]) => run.timedOut);
  if (late.length)
    return {
      status: 'unclear',
      detail: late.map(([moment, run]) => `${moment}: ${timeoutDetail(run, timeoutMs)}`).join('; '),
      newFailures: [],
    };
  const newFailures = compareRuns(before, after, places);
  if (newFailures.length) return { status: 'broken', newFailures };
  if (after.exit !== 0 && before.exit === 0)
    return { status: 'broken', detail: tail(after.output), newFailures };
  const results = leftOut(before, after, tests);
  if (after.exit === 0 || (before.failed.length && after.failed.length)) {
    const unread = results ?? withoutCount(before, after, tests);
    if (unread) return { status: 'unclear', detail: unread, newFailures };
    if (before.counts.pass === 0)
      return {
        status: 'unclear',
        detail: 'before: no test passed, so a break would not show',
        newFailures,
      };
    if (before.counts.pass === before.files)
      return {
        status: 'unclear',
        detail: `before: all ${before.files} that passed are files ${NO_TEST_RAN}, so a break would not show`,
        newFailures,
      };
    const less = ['tests', 'pass'].some((name) => after.counts[name] < before.counts[name]);
    return { status: less ? 'fewer' : 'same', newFailures };
  }
  const silent = before.failed.length ? after : before;
  return {
    status: 'unclear',
    detail: `${results ? `${results}; ` : ''}both runs failed and the one ${silent === before ? 'before' : 'after'} the changes names no failing test: ${tail(silent.output)}`,
    newFailures,
  };
}

function checkOut(out) {
  if (!existsSync(out)) return;
  if (!lstatSync(out).isDirectory() || readdirSync(out).length)
    throw new InputError(`--out must be a new or empty directory: ${out}`);
}

export async function runProbe({ root, plan, out, linkNodeModules: link = false }) {
  checkOut(out);
  const copies = [];
  const cleanup = () => copies.splice(0).forEach((copy) => copy.cleanup());
  const release = onInterrupt(cleanup);
  try {
    copies.push(isolate(root));
    copies.push(isolate(root));
    const [before, after] = copies.map(({ copy }) => copy);
    const files = filesOf(after);
    if (link) for (const copy of [before, after]) linkNodeModules(root, copy);
    const { places, counts } = placesAfter(files, plan.changes);
    applyChanges(after, plan.changes);
    setIndex(root, before, []);
    setIndex(root, after, plan.changes);
    const changes = plan.changes.map((change, index) => ({
      [change.kind]: change.from,
      ...(change.to === null ? {} : { to: change.to }),
      words: wordsOf(change, files),
      files: counts[index],
    }));
    const words = changes.flatMap((change) => change.words);
    const unseen = unseenWords(before, files, words);
    const left = whatIsLeft(after, places, words);
    try {
      mkdirSync(out, { recursive: true });
    } catch (error) {
      throw new InputError(`--out cannot be created: ${out} (${error.code ?? error.message})`);
    }
    const settings = {
      timeoutMs: plan.timeoutMs,
      environment: link ? LINKED_ENVIRONMENT : {},
      out,
      names: namesOf(files),
    };
    const suites = [];
    for (const suite of plan.suites) {
      const runs = {
        before: await runSuite(before, suite, 'before', settings),
        after: await runSuite(after, suite, 'after', settings),
      };
      const row = ({ exit, timedOut, durationMs, counts: said }) => ({
        exit,
        timedOut,
        durationMs,
        ...said,
      });
      suites.push({
        ...suite,
        ...judge(runs.before, runs.after, places, {
          timeoutMs: plan.timeoutMs,
          tests: suite.tests,
        }),
        ...filesNotice(runs.before),
        before: row(runs.before),
        after: row(runs.after),
      });
    }
    const count = (rows, field, value) => rows.filter((row) => row[field] === value).length;
    const result = {
      schema: PROBE_SCHEMA,
      head: git(before, ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
      changes,
      suites,
      left,
      unseen,
      summary: {
        suites: suites.length,
        broken: count(suites, 'status', 'broken'),
        fewer: count(suites, 'status', 'fewer'),
        unclear: count(suites, 'status', 'unclear'),
        newFailures: suites.reduce((sum, { newFailures }) => sum + newFailures.length, 0),
        links: count(left, 'kind', 'link'),
        anchors: count(left, 'kind', 'anchor'),
        words: count(left, 'kind', 'word'),
        unseen: unseen.length,
      },
    };
    writeFileSync(resolve(out, RESULT), `${JSON.stringify(result, null, 2)}\n`);
    return result;
  } finally {
    release();
    cleanup();
  }
}

function format({ suites, left, unseen, summary }, out) {
  const change = (name, { before, after }) =>
    `${name} ${before[name] ?? '-'} -> ${after[name] ?? '-'}`;
  return [
    ...suites.flatMap((suite) => [
      [
        suite.id,
        suite.status,
        ...['exit', 'tests', 'pass'].map((name) => change(name, suite)),
      ].join('\t'),
      ...(suite.detail ? [`  ${suite.detail.replaceAll('\n', '\n  ')}`] : []),
      ...(suite.notice ? [`  ${suite.notice}`] : []),
      ...suite.newFailures.map(
        ({ file, name, firstLine }) => `  ${file ?? '-'} > ${name}: ${firstLine ?? ''}`,
      ),
    ]),
    ...left
      .slice(0, LISTED)
      .map(({ kind, path, line, target }) => `${kind}\t${path}:${line}\t${target}`),
    ...(left.length > LISTED ? [`... ${left.length - LISTED} more in ${RESULT}`] : []),
    ...unseen.map((word) => `unseen\t${word}\tno line and no path had it before the changes`),
    Object.entries(summary)
      .map(([key, value]) => `${key} ${value}`)
      .join(' '),
    `output: ${out}`,
  ].join('\n');
}

const USAGE =
  'usage: prototype-probe --spec <JSON> --out <new or empty directory> [--link-node-modules] [--root <repo>]';
const SPEC_HELP =
  'spec: its fields are in the head comment of scripts/agents/common/prototype-probe.mjs, from `Spec:`';

function parseOptions(argv) {
  try {
    return parseArgs({
      args: argv,
      options: {
        spec: { type: 'string' },
        out: { type: 'string' },
        root: { type: 'string' },
        'link-node-modules': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch (error) {
    throw new InputError(error.message);
  }
}

export async function main(
  argv,
  { cwd = process.cwd(), log = console.log, error = console.error } = {},
) {
  try {
    const values = parseOptions(argv);
    if (values.help) {
      log(`${USAGE}\n${SPEC_HELP}`);
      return 0;
    }
    if (!values.spec || !values.out) throw new InputError(USAGE);
    const link = values['link-node-modules'] ?? false;
    const plan = validateProbe(readSpec(resolve(cwd, values.spec)), { linkNodeModules: link });
    const root = gitRoot(values.root ? resolve(cwd, values.root) : cwd);
    const out = resolve(cwd, values.out);
    const result = await runProbe({ root, plan, out, linkNodeModules: link });
    log(format(result, out));
    const { suites, left, unseen } = result;
    return left.length || unseen.length || suites.some(({ status }) => status !== 'same') ? 1 : 0;
  } catch (caught) {
    if (!(caught instanceof InputError)) throw caught;
    error(caught.message);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.stack ?? error.message);
      process.exitCode = 2;
    },
  );
}
