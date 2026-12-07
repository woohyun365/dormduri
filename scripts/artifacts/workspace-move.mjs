#!/usr/bin/env node

// Move tool (repo-only, for the transition to the location model): moves one bundle of workspace paths and rewrites
// the links of the current documents. `plan` turns a bundle spec into a dry-run list, the same for the same input;
// `apply` takes an approval record and that dry-run's digest, checks that no open review packet or native task holds
// a moved path, renames on one file system only, rewrites the current documents, runs the plan reference check and the
// layout guard before and after, and writes a receipt; `revert` undoes an apply from its receipt. Nothing is deleted.
// Spec fields, the documents it rewrites and the procedure: docs/development/agent-workflows/workspace-layout.md
//
// Usage: node scripts/artifacts/workspace-move.mjs plan --spec <spec.json> [--root <repo>] [--format json|tsv]
//        node scripts/artifacts/workspace-move.mjs apply --spec <spec.json> --approval <file> --digest <sha256>
//          --receipt <new directory> [--root <repo>]
//        node scripts/artifacts/workspace-move.mjs revert --receipt <directory> [--root <repo>]
// Exit 0 = done, 1 = refused, 2 = usage error.

import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { checkOpenPackets } from '../agents/claude/review-packet-open.mjs';
import { decodeTarget } from '../agents/common/markdown-links.mjs';
import { checkPlanReferences } from '../agents/common/plan-reference-check.mjs';
import { checkWorkspaceLayout } from '../git/workspace-layout-check.mjs';
import { resolveArtifactPath } from './paths.mjs';
import {
  loadWorkspaceLayout,
  locationModelPath,
  planDirectoryPlace,
  planUnitRule,
  workspaceRoot,
} from './workspace-layout.mjs';

export const SPEC_SCHEMA = 'workspace-move-spec/v1';
export const PLAN_SCHEMA = 'workspace-move-plan/v1';
export const RECEIPT_SCHEMA = 'workspace-move-receipt/v1';
const SPEC_FIELDS = ['schema', 'bundle', 'moves', 'exclude', 'documents', 'scan'];
const OPEN_PACKET = ['open', 'open-unreadable-inputs'];
const RUNTIME_KINDS = { packets: 'claude-review-packets', registry: 'claude-native' };
const USAGE =
  'usage: workspace-move plan --spec <spec.json> [--root <repo>] [--format json|tsv] | ' +
  'workspace-move apply --spec <spec.json> --approval <file> --digest <sha256> --receipt <new directory> ' +
  '[--root <repo>] | workspace-move revert --receipt <directory> [--root <repo>]';

class UsageError extends Error {}

function refuse(message) {
  throw new Error(`workspace-move refused: ${message}`);
}

const under = (path, parent) => path === parent || path.startsWith(`${parent}/`);
const at = (root, path) => resolve(root, ...path.split('/'));
// The entry at a path, or undefined when nothing is there or a file stands in place of a parent directory.
function entryOf(root, path) {
  try {
    return lstatSync(at(root, path), { throwIfNoEntry: false });
  } catch (error) {
    if (error.code === 'ENOTDIR') return undefined;
    throw error;
  }
}
const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
const byText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const sortedNames = (directory) => readdirSync(directory).sort(byText);

function repositoryPath(name, value) {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.includes('\0') ||
    value.includes('\\') ||
    isAbsolute(value) ||
    value.split('/').some((segment) => segment === '' || segment === '.' || segment === '..')
  )
    throw new UsageError(`${name} ${JSON.stringify(value)} is not a repository-relative path`);
  return value;
}

const pathList = (spec, field) => {
  if (spec[field] === undefined) return [];
  if (!Array.isArray(spec[field])) throw new UsageError(`spec ${field} must be a list of paths`);
  return [
    ...new Set(spec[field].map((value, index) => repositoryPath(`${field}[${index}]`, value))),
  ].sort(byText);
};

// The spec: its schema, a bundle name, moves whose paths do not overlap, excluded paths inside a moved path, the
// coordination documents it rewrites and the directories it only reads for links.
export function checkSpec(spec) {
  if (spec?.schema !== SPEC_SCHEMA) throw new UsageError(`spec schema must be ${SPEC_SCHEMA}`);
  for (const field of Object.keys(spec))
    if (!SPEC_FIELDS.includes(field)) throw new UsageError(`spec has unknown field ${field}`);
  if (typeof spec.bundle !== 'string' || spec.bundle === '')
    throw new UsageError('spec bundle must be a non-empty name');
  if (!Array.isArray(spec.moves) || spec.moves.length === 0)
    throw new UsageError('spec moves must list at least one move');
  const moves = spec.moves.map((move, index) => ({
    from: repositoryPath(`moves[${index}].from`, move?.from),
    to: repositoryPath(`moves[${index}].to`, move?.to),
  }));
  for (const [index, move] of moves.entries()) {
    if (under(move.to, move.from))
      throw new UsageError(`moves[${index}] puts ${move.to} inside its source ${move.from}`);
    for (const other of moves.slice(index + 1))
      for (const [left, right] of [
        [move.from, other.from],
        [move.to, other.to],
        [move.from, other.to],
        [move.to, other.from],
      ])
        if (under(left, right) || under(right, left))
          throw new UsageError(`moves overlap: ${left} and ${right}`);
  }
  const exclude = pathList(spec, 'exclude');
  for (const path of exclude)
    if (!moves.some((move) => under(path, move.from)))
      throw new UsageError(`exclude ${path} is not inside a moved path`);
  return {
    bundle: spec.bundle,
    moves,
    exclude,
    documents: pathList(spec, 'documents'),
    scan: pathList(spec, 'scan'),
  };
}

// The renames of one move: the move itself, or, around an excluded path inside it, one rename per entry beside the
// excluded path at each level down to it.
function renamesOf(root, from, to, exclude) {
  const inside = exclude.filter((path) => under(path, from));
  if (inside.length === 0) return [{ from, to }];
  if (inside.includes(from)) return [];
  if (!entryOf(root, from)?.isDirectory()) return [{ from, to }];
  return sortedNames(at(root, from)).flatMap((name) =>
    renamesOf(root, `${from}/${name}`, `${to}/${name}`, inside),
  );
}

function measure(root, path) {
  const entry = entryOf(root, path);
  if (!entry) return { files: 0, bytes: 0 };
  if (!entry.isDirectory()) return { files: 1, bytes: entry.size };
  const total = { files: 0, bytes: 0 };
  for (const name of readdirSync(at(root, path))) {
    const inner = measure(root, `${path}/${name}`);
    total.files += inner.files;
    total.bytes += inner.bytes;
  }
  return total;
}

function conflictOf(root, rename) {
  if (!entryOf(root, rename.from)) return 'source-missing';
  if (entryOf(root, rename.to)) return 'target-exists';
  const parts = rename.to.split('/');
  for (let depth = 1; depth < parts.length; depth += 1) {
    const entry = entryOf(root, parts.slice(0, depth).join('/'));
    if (!entry) break;
    if (!entry.isDirectory()) return 'target-parent';
  }
  return null;
}

// The place the location model gives a directory or a file (locationModelPath reads the entries below it).
const modelPlace = (path, layout) => locationModelPath(`${path}/_`, layout)?.slice(0, -2) ?? null;

function moveKind(move, rule, layout) {
  const expected = modelPlace(move.from, layout);
  if (expected === move.to) return { kind: 'model', expected };
  const unit = move.to.startsWith(`${rule.root}/`)
    ? move.to.slice(rule.root.length + 1).split('/')
    : [];
  if (
    move.from.startsWith(`${rule.root}/`) &&
    move.from.endsWith('.md') &&
    unit.at(-1) === rule.planFile &&
    planDirectoryPlace(unit.slice(0, -1), rule).place === 'unit'
  )
    return { kind: 'plan-file', expected: null };
  return { kind: 'off-model', expected };
}

const isMarkdown = (path) => path.endsWith('.md');

// Markdown files below a directory, or the path itself when it is a Markdown file; symlinks not followed. `skip` leaves
// out a directory and everything below it.
function markdownBelow(root, path, skip = () => false) {
  const found = [];
  const visit = (directory) => {
    for (const name of sortedNames(at(root, directory))) {
      const child = `${directory}/${name}`;
      const entry = entryOf(root, child);
      if (entry.isDirectory()) {
        if (!skip(child)) visit(child);
      } else if (entry.isFile() && isMarkdown(name)) found.push(child);
    }
  };
  const entry = entryOf(root, path);
  if (entry?.isDirectory()) visit(path);
  else if (entry?.isFile() && isMarkdown(path)) found.push(path);
  return found;
}

// Current documents are rewritten: the Markdown below the plans root outside the fixed lifecycle and work directories
// and the spec's coordination documents. Read-only documents are only read for links: the fixed lifecycle documents and
// the Markdown of the spec's scan directories.
function documentsOf(root, spec, rule) {
  const place = (path) =>
    planDirectoryPlace(path.slice(rule.root.length + 1).split('/'), rule).place;
  const current = markdownBelow(root, rule.root, (path) => ['fixed', 'work'].includes(place(path)));
  for (const path of spec.documents) {
    if (!entryOf(root, path)?.isFile()) refuse(`document ${path} is not a file`);
    current.push(path);
  }
  const currentSet = new Set(current);
  const fixed = markdownBelow(root, rule.root, (path) => place(path) === 'work').filter(
    (path) => !currentSet.has(path),
  );
  const scanned = [...fixed];
  for (const path of spec.scan) {
    if (!entryOf(root, path)) refuse(`scan path ${path} does not exist`);
    scanned.push(...markdownBelow(root, path).filter((file) => !currentSet.has(file)));
  }
  return {
    current: [...currentSet].sort(byText),
    scanned: [...new Set(scanned)].sort(byText),
  };
}

const FENCE = /^\s*(`{3,}|~{3,})/u;
const SCHEME = /^(?:[a-z]+:|\/\/)/iu;

// Relative link targets outside code: inline `](target)` (images too) and reference definitions, with their place.
function linksOf(text) {
  const found = [];
  let fence = null;
  for (const [index, line] of text.split('\n').entries()) {
    const marker = FENCE.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker[0];
      else if (fence === marker[0]) fence = null;
      continue;
    }
    if (fence) continue;
    const masked = line.replace(/`+[^`\n]*`+/gu, (span) => ' '.repeat(span.length));
    const targets = [...masked.matchAll(/\]\(([^\s)]+)/gu)].map((match) => ({
      start: match.index + 2,
      raw: match[1],
    }));
    const definition = /^(\s*\[[^\]]+\]:\s*)(\S+)/u.exec(masked);
    if (definition) targets.push({ start: definition[1].length, raw: definition[2] });
    for (const target of targets)
      if (!SCHEME.test(target.raw) && !target.raw.startsWith('#'))
        found.push({ line: index + 1, ...target });
  }
  return found;
}

// A link target as a repository-relative path, or null when it leaves the repository.
function linkPath(document, raw) {
  const hash = raw.indexOf('#');
  const file = decodeTarget(hash < 0 ? raw : raw.slice(0, hash));
  const path = posix.normalize(posix.join(posix.dirname(document), file));
  return path === '..' || path.startsWith('../') ? null : path.replace(/\/$/u, '');
}

function rewrittenTarget(raw, newDocument, target) {
  const hash = raw.indexOf('#');
  const file = hash < 0 ? raw : raw.slice(0, hash);
  const fragment = hash < 0 ? '' : raw.slice(hash);
  let text = posix.relative(posix.dirname(newDocument), target) || '.';
  if (file.endsWith('/')) text += '/';
  if (decodeTarget(file) !== file) text = encodeURI(text);
  return `${text}${fragment}`;
}

function survey(root, input, layout) {
  const spec = checkSpec(input);
  const rule = planUnitRule(layout);
  const moves = spec.moves.map((move) => ({
    ...move,
    ...moveKind(move, rule, layout),
    renames: renamesOf(root, move.from, move.to, spec.exclude),
  }));
  const renames = moves.flatMap((move) => move.renames);
  const map = (path) => {
    const rename = renames.find((candidate) => under(path, candidate.from));
    return rename ? `${rename.to}${path.slice(rename.from.length)}` : path;
  };
  const documents = documentsOf(root, spec, rule);
  const current = new Set(documents.current);
  const incoming = moves.map(() => 0);
  const rewrites = [];
  for (const document of [...documents.current, ...documents.scanned]) {
    const moved = map(document);
    for (const link of linksOf(readFileSync(at(root, document), 'utf8'))) {
      const target = linkPath(document, link.raw);
      if (target === null) continue;
      const index = moves.findIndex(
        (move) =>
          !under(document, move.from) && move.renames.some((rename) => under(target, rename.from)),
      );
      if (index >= 0) incoming[index] += 1;
      if (!current.has(document) || (moved === document && map(target) === target)) continue;
      const to = rewrittenTarget(link.raw, moved, map(target));
      if (to !== link.raw)
        rewrites.push({
          file: document,
          at: moved,
          line: link.line,
          column: link.start + 1,
          from: link.raw,
          to,
        });
    }
  }
  rewrites.sort(
    (left, right) =>
      byText(left.file, right.file) || left.line - right.line || left.column - right.column,
  );
  const measured = moves.map((move) =>
    move.renames.reduce(
      (total, rename) => {
        const inner = measure(root, rename.from);
        return { files: total.files + inner.files, bytes: total.bytes + inner.bytes };
      },
      { files: 0, bytes: 0 },
    ),
  );
  const conflicts = renames
    .map((rename) => ({ ...rename, reason: conflictOf(root, rename) }))
    .filter((conflict) => conflict.reason !== null);
  const plan = {
    schema: PLAN_SCHEMA,
    bundle: spec.bundle,
    moves: moves.map((move, index) => ({
      from: move.from,
      to: move.to,
      kind: move.kind,
      expected: move.expected,
      files: measured[index].files,
      bytes: measured[index].bytes,
      incomingLinks: incoming[index],
      renames: move.renames,
    })),
    excluded: spec.exclude,
    offModel: moves
      .filter((move) => move.kind === 'off-model')
      .map(({ from, to, expected }) => ({ from, to, expected })),
    conflicts,
    rewrites,
    documents: {
      current: documents.current.length,
      scanned: documents.scanned.length,
      rewritten: new Set(rewrites.map((rewrite) => rewrite.file)).size,
    },
    summary: {
      moves: moves.length,
      renames: renames.length,
      files: measured.reduce((total, entry) => total + entry.files, 0),
      bytes: measured.reduce((total, entry) => total + entry.bytes, 0),
      incomingLinks: incoming.reduce((total, count) => total + count, 0),
      rewrites: rewrites.length,
      conflicts: conflicts.length,
      offModel: moves.filter((move) => move.kind === 'off-model').length,
      excluded: spec.exclude.length,
    },
  };
  plan.digest = digestOf(JSON.stringify(plan));
  return { plan, renames, map, documents };
}

export function planMove(root, spec, { layout = loadWorkspaceLayout() } = {}) {
  return survey(realpathSync(root), spec, layout).plan;
}

export function formatPlanTsv(plan) {
  const rows = [['digest', plan.digest]];
  for (const move of plan.moves)
    rows.push(['move', move.from, move.to, move.kind, move.files, move.bytes, move.incomingLinks]);
  for (const move of plan.moves)
    for (const rename of move.renames) rows.push(['rename', rename.from, rename.to]);
  for (const conflict of plan.conflicts)
    rows.push(['conflict', conflict.from, conflict.to, conflict.reason]);
  for (const path of plan.excluded) rows.push(['excluded', path]);
  for (const move of plan.offModel)
    rows.push(['off-model', move.from, move.to, move.expected ?? '']);
  for (const rewrite of plan.rewrites)
    rows.push(['rewrite', rewrite.file, rewrite.line, rewrite.from, rewrite.to, rewrite.at]);
  return `${rows.map((row) => row.join('\t')).join('\n')}\n`;
}

// A task directory of the native registry is named by its task id, the shape the registry owner gives it
// (scripts/agents/claude/native-session.mjs taskDirectory). Other entries of the registry, such as the hook's pending
// stop records and recovery markers, are not tasks.
export const TASK_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;

// Open native tasks of a registry directory: registered, neither completed nor released, with the paths they read or
// write. A task directory whose record cannot be read, or has none, holds every path.
function openTasks(root, registry) {
  const tasks = [];
  if (!lstatSync(registry, { throwIfNoEntry: false })?.isDirectory()) return tasks;
  for (const name of sortedNames(registry)) {
    if (!TASK_ID.test(name)) continue;
    const dir = join(registry, name);
    if (!lstatSync(dir).isDirectory()) continue;
    if (existsSync(join(dir, 'completion.json')) || existsSync(join(dir, 'observation-error.json')))
      continue;
    let record;
    try {
      ({ record } = JSON.parse(readFileSync(join(dir, 'task.json'), 'utf8')));
    } catch {
      tasks.push({ taskId: name, paths: null });
      continue;
    }
    if (record?.root !== root) continue;
    const task = record.input?.nativeRequest?.task ?? {};
    const paths = [task.readScope, task.writeScope]
      .flatMap((list) => (Array.isArray(list) ? list : []))
      .filter((path) => typeof path === 'string');
    tasks.push({ taskId: name, paths });
  }
  return tasks;
}

// What holds a moved path: an open review packet whose inputs bind it, an open native task that reads or writes it,
// and every open packet or task of a packet or registry directory the bundle moves. Both the current place of those
// runtime directories and their place before the runtime move are read.
function windowHolders(root, sources, now, layout) {
  const repositoryRelative = (path) => relative(root, path).split(sep).join('/');
  const tools = workspaceRoot('tools', layout).path;
  const places = [
    {
      packets: repositoryRelative(resolveArtifactPath(root, [RUNTIME_KINDS.packets], {})),
      registry: repositoryRelative(resolveArtifactPath(root, [RUNTIME_KINDS.registry], {})),
    },
    {
      packets: `${tools}/${RUNTIME_KINDS.packets}`,
      registry: `${tools}/${RUNTIME_KINDS.registry}`,
    },
  ];
  const holds = (place) => sources.some((source) => under(place, source) || under(source, place));
  const holders = [];
  for (const place of places) {
    const result = checkOpenPackets({
      root,
      paths: holds(place.packets) ? [''] : sources,
      now,
      packets: at(root, place.packets),
      registry: at(root, place.registry),
    });
    for (const packet of result.packets)
      if (OPEN_PACKET.includes(packet.state))
        holders.push(
          `open review packet ${packet.reviewId} in ${place.packets} holds ${packet.boundPaths?.join(', ') || 'its inputs'}`,
        );
    if (result.summary.unreadableTasks > 0)
      holders.push(
        `${result.summary.unreadableTasks} unreadable reviewer task in ${place.registry}`,
      );
    const all = holds(place.registry);
    for (const task of openTasks(root, at(root, place.registry)))
      if (
        all ||
        task.paths === null ||
        task.paths.some((path) =>
          sources.some((source) => under(path, source) || under(source, path)),
        )
      )
        holders.push(`open native task ${task.taskId} in ${place.registry} holds a moved path`);
  }
  return [...new Set(holders)];
}

function nearestExisting(root, path) {
  const parts = path.split('/');
  for (let depth = parts.length; depth > 0; depth -= 1) {
    const candidate = at(root, parts.slice(0, depth).join('/'));
    if (existsSync(candidate)) return candidate;
  }
  return root;
}

// Plan reference check of the documents at their place (`place` maps a document to it), each finding keyed by the
// document it came from so findings before and after a move compare.
function references(root, documents, place) {
  const files = documents
    .map((document) => ({ document, path: at(root, place(document)), display: place(document) }))
    .filter(({ path }) => existsSync(path))
    .map((entry) => ({ ...entry, text: readFileSync(entry.path, 'utf8') }));
  const origin = new Map(files.map(({ document, display }) => [display, document]));
  const result = checkPlanReferences({ root, files });
  const keyed = (list, kind) =>
    list.map((finding) => ({
      ...finding,
      finding: kind,
      key: [origin.get(finding.file), finding.line, finding.kind, finding.detail].join('\0'),
    }));
  return [...keyed(result.violations, 'violation'), ...keyed(result.unavailable, 'unavailable')];
}

function newFindings(before, after) {
  const counts = new Map();
  for (const { key } of before) counts.set(key, (counts.get(key) ?? 0) + 1);
  return after.filter(({ key }) => {
    const left = counts.get(key) ?? 0;
    if (left > 0) counts.set(key, left - 1);
    return left === 0;
  });
}

// Undoes an apply: the rewritten documents get their backup bytes back at their current place, then each rename runs
// backwards, last first. A document not rewritten yet keeps its bytes. Directories made for the targets stay.
function undo(root, record, receipt) {
  for (const document of record.documents.filter(({ after }) => after !== undefined))
    writeFileSync(at(root, document.path), readFileSync(join(receipt, document.backup)));
  for (const rename of [...record.renames].reverse()) {
    mkdirSync(dirname(at(root, rename.from)), { recursive: true });
    renameSync(at(root, rename.to), at(root, rename.from));
  }
}

const shown = ({ file, line, kind, ref }) => `${file}:${line} ${kind} ${ref}`;

export function applyMove(
  root,
  spec,
  {
    approval,
    digest,
    receipt,
    now = Date.now(),
    device = (path) => lstatSync(path).dev,
    layout = loadWorkspaceLayout(),
  } = {},
) {
  root = realpathSync(root);
  for (const [name, value] of Object.entries({ approval, digest, receipt }))
    if (typeof value !== 'string' || value === '') throw new UsageError(`apply needs --${name}`);
  const { plan, renames, map, documents } = survey(root, spec, layout);
  if (digest !== plan.digest)
    refuse(
      `digest ${digest} is not the dry-run digest ${plan.digest}; approve the current dry-run`,
    );
  let approvalBytes;
  try {
    if (!lstatSync(approval).isFile()) throw new Error('not a file');
    approvalBytes = readFileSync(approval);
  } catch {
    refuse(`approval record ${approval} is not a readable file`);
  }
  if (plan.conflicts.length)
    refuse(
      `conflicts: ${plan.conflicts.map((conflict) => `${conflict.from} -> ${conflict.to} ${conflict.reason}`).join(', ')}`,
    );
  const receiptDirectory = resolve(receipt);
  const receiptInside = relative(root, receiptDirectory).split(sep).join('/');
  if (
    renames.some((rename) => under(receiptInside, rename.from) || under(receiptInside, rename.to))
  )
    refuse(`receipt ${receipt} lies inside a moved path`);
  if (existsSync(receiptDirectory)) refuse(`receipt ${receipt} exists; give a new directory`);
  const holders = windowHolders(
    root,
    renames.map((rename) => rename.from),
    now,
    layout,
  );
  if (holders.length) refuse(holders.join('; '));
  for (const rename of renames)
    if (device(at(root, rename.from)) !== device(nearestExisting(root, rename.to)))
      refuse(`${rename.from} -> ${rename.to} crosses to another file system; rename stays on one`);

  const checked = [...documents.current, ...documents.scanned];
  const referencesBefore = references(root, checked, (document) => document);
  const guardBefore = checkWorkspaceLayout(root);
  const edits = new Map();
  for (const rewrite of plan.rewrites) {
    if (!edits.has(rewrite.file)) edits.set(rewrite.file, []);
    edits.get(rewrite.file).push(rewrite);
  }
  mkdirSync(join(receiptDirectory, 'backup'), { recursive: true });
  const record = {
    schema: RECEIPT_SCHEMA,
    bundle: plan.bundle,
    root,
    digest: plan.digest,
    status: 'applying',
    appliedAt: new Date(now).toISOString(),
    approval: { path: resolve(approval), sha256: digestOf(approvalBytes) },
    table: plan.moves.map(({ from, to }) => ({ from, to })),
    renames: [],
    excluded: plan.excluded,
    documents: [],
  };
  const write = () =>
    writeFileSync(join(receiptDirectory, 'receipt.json'), `${JSON.stringify(record, null, 2)}\n`);
  for (const [index, file] of [...edits.keys()].entries()) {
    const bytes = readFileSync(at(root, file));
    const backup = `backup/${index}.md`;
    writeFileSync(join(receiptDirectory, backup), bytes);
    record.documents.push({ path: map(file), original: file, before: digestOf(bytes), backup });
  }
  write();
  try {
    for (const rename of renames) {
      mkdirSync(dirname(at(root, rename.to)), { recursive: true });
      renameSync(at(root, rename.from), at(root, rename.to));
      record.renames.push(rename);
    }
    for (const document of record.documents) {
      const lines = readFileSync(at(root, document.path), 'utf8').split('\n');
      for (const edit of [...edits.get(document.original)].reverse()) {
        const line = lines[edit.line - 1];
        const start = edit.column - 1;
        lines[edit.line - 1] =
          line.slice(0, start) + edit.to + line.slice(start + edit.from.length);
      }
      writeFileSync(at(root, document.path), lines.join('\n'));
      document.after = digestOf(readFileSync(at(root, document.path)));
    }
  } catch (failure) {
    undo(root, record, receiptDirectory);
    record.status = 'undone';
    record.failure = failure.message;
    write();
    throw failure;
  }
  const referencesAfter = references(root, checked, map);
  const guardAfter = checkWorkspaceLayout(root);
  const current = new Set(documents.current);
  const added = newFindings(referencesBefore, referencesAfter).map(
    ({ key, finding, ...entry }) => ({ origin: key.split('\0')[0], finding, ...entry }),
  );
  const isRewritten = (entry) => current.has(entry.origin) && entry.finding === 'violation';
  const guardKey = (issue) => `${issue.kind}\0${issue.path}`;
  const guardKnown = new Set(guardBefore.map(guardKey));
  record.references = {
    before: referencesBefore.length,
    after: referencesAfter.length,
    rewritten: added.filter(isRewritten),
    other: added.filter((entry) => !isRewritten(entry)),
  };
  record.guard = {
    before: guardBefore.length,
    after: guardAfter.length,
    new: guardAfter.filter((issue) => !guardKnown.has(guardKey(issue))),
  };
  if (record.references.rewritten.length) {
    undo(root, record, receiptDirectory);
    record.status = 'undone';
    write();
    refuse(
      `new violation in a rewritten document: ${record.references.rewritten.map(shown).join(', ')}; the apply is undone (receipt ${receipt})`,
    );
  }
  record.status = 'applied';
  write();
  return {
    status: record.status,
    receipt: receiptDirectory,
    renames: record.renames.length,
    documents: record.documents.length,
    references: { rewritten: 0, other: record.references.other.length },
    guard: { new: record.guard.new.length },
  };
}

// Undoes an apply from its receipt. It moves each renamed path back, so it first measures the window apply measured, on
// the places the renames gave: an open packet or native task opened since the apply holds a path it would move back.
export function revertMove(
  root,
  { receipt, now = Date.now(), layout = loadWorkspaceLayout() } = {},
) {
  root = realpathSync(root);
  if (typeof receipt !== 'string' || receipt === '') throw new UsageError('revert needs --receipt');
  const receiptDirectory = resolve(receipt);
  if (existsSync(join(receiptDirectory, 'revert.json')))
    refuse(`receipt ${receipt} is already reverted`);
  let record;
  try {
    record = JSON.parse(readFileSync(join(receiptDirectory, 'receipt.json'), 'utf8'));
  } catch {
    refuse(`receipt ${receipt} has no readable receipt.json`);
  }
  if (record.schema !== RECEIPT_SCHEMA || record.root !== root)
    refuse(`receipt ${receipt} is not a ${RECEIPT_SCHEMA} receipt of ${root}`);
  if (record.status !== 'applied') refuse(`receipt ${receipt} is ${record.status}, not applied`);
  for (const document of record.documents)
    if (
      !existsSync(at(root, document.path)) ||
      digestOf(readFileSync(at(root, document.path))) !== document.after
    )
      refuse(
        `${document.path} changed after the apply; restore it from ${document.backup} by hand`,
      );
  for (const rename of record.renames)
    if (!entryOf(root, rename.to) || entryOf(root, rename.from))
      refuse(
        `${rename.to} -> ${rename.from} cannot run backwards: the target is missing or the source is taken`,
      );
  const holders = windowHolders(
    root,
    record.renames.map((rename) => rename.to),
    now,
    layout,
  );
  if (holders.length) refuse(holders.join('; '));
  undo(root, record, receiptDirectory);
  const result = {
    schema: RECEIPT_SCHEMA,
    status: 'reverted',
    revertedAt: new Date(now).toISOString(),
    renames: record.renames.length,
    documents: record.documents.length,
  };
  writeFileSync(join(receiptDirectory, 'revert.json'), `${JSON.stringify(result, null, 2)}\n`);
  return {
    status: result.status,
    receipt: receiptDirectory,
    renames: result.renames,
    documents: result.documents,
  };
}

const COMMANDS = {
  plan: { needs: ['spec'], takes: ['spec', 'root', 'format'] },
  apply: {
    needs: ['spec', 'approval', 'digest', 'receipt'],
    takes: ['spec', 'root', 'approval', 'digest', 'receipt'],
  },
  revert: { needs: ['receipt'], takes: ['receipt', 'root'] },
};

function readSpec(cwd, path) {
  try {
    return JSON.parse(readFileSync(resolve(cwd, path), 'utf8'));
  } catch {
    throw new UsageError(`spec ${path} is not a readable JSON file`);
  }
}

export function main(argv, { cwd = process.cwd(), log = console.log, error = console.error } = {}) {
  try {
    const [command, ...rest] = argv.filter((argument) => argument !== '--');
    const entry = COMMANDS[command];
    if (!entry) throw new UsageError(`give a command: ${Object.keys(COMMANDS).join(', ')}`);
    let values;
    try {
      ({ values } = parseArgs({
        args: rest,
        options: Object.fromEntries(entry.takes.map((name) => [name, { type: 'string' }])),
        strict: true,
        allowPositionals: false,
      }));
    } catch (failure) {
      throw new UsageError(failure.message);
    }
    for (const name of entry.needs)
      if (values[name] === undefined) throw new UsageError(`${command} needs --${name}`);
    const root = resolve(cwd, values.root ?? '.');
    if (command === 'plan') {
      const format = values.format ?? 'json';
      if (!['json', 'tsv'].includes(format)) throw new UsageError('--format is json or tsv');
      const plan = planMove(root, readSpec(cwd, values.spec));
      log(format === 'json' ? JSON.stringify(plan, null, 2) : formatPlanTsv(plan).trimEnd());
    } else if (command === 'apply')
      log(
        JSON.stringify(
          applyMove(root, readSpec(cwd, values.spec), {
            approval: resolve(cwd, values.approval),
            digest: values.digest,
            receipt: resolve(cwd, values.receipt),
          }),
          null,
          2,
        ),
      );
    else log(JSON.stringify(revertMove(root, { receipt: resolve(cwd, values.receipt) }), null, 2));
    return 0;
  } catch (failure) {
    error(failure.message);
    if (!(failure instanceof UsageError)) return 1;
    error(USAGE);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
