#!/usr/bin/env node

// Commit-time detector for the workspace layout manifest (scripts/artifacts/workspace-layout.*.json): retired and
// unknown top-level roots, the plans and artifacts child rules, manifest roots whose tracking disagrees with
// .gitignore, and the tracked scope guard (tracked-scope.mjs) with its capacity line.
// Detection, not prevention: hosts should start at the repository root and write evidence under the manifest roots.
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { declaredPlanIds } from '../agents/common/plan-store.mjs';
import {
  BINDING_FILE,
  loadWorkspaceLayout,
  planDirectoryPlace,
  planUnitRule,
  workspaceRoot,
} from '../artifacts/workspace-layout.mjs';
import { checkTrackedScope, formatCapacity } from './tracked-scope.mjs';

const PROBE = 'htyc-layout-probe.md';

// Untracked and ignored entries. --directory collapses wholly ignored trees (node_modules, .artifacts/tools)
// and nested repositories; the ignored listing adds ignored entries at any depth, judged like untracked entries.
export function listUntrackedEntries(root) {
  const list = (...args) =>
    execFileSync(
      'git',
      ['ls-files', '--others', '--directory', '--exclude-standard', '-z', ...args],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      },
    )
      .split('\0')
      .filter(Boolean);
  return [...new Set([...list(), ...list('--ignored')])];
}

export function listTrackedTopLevel(root) {
  return new Set(
    execFileSync('git', ['ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\0')
      .filter(Boolean)
      .map((path) => path.split('/')[0]),
  );
}

// A guard exclusion is a .gitignore pattern without a slash inside, so it is matched against one name.
function matchesPattern(pattern, name) {
  const body = pattern.replace(/^\/|\/$/gu, '');
  const source = body
    .replace(/[.+^${}()|[\]\\]/gu, '\\$&')
    .replaceAll('*', '[^/]*')
    .replaceAll('?', '[^/]');
  return new RegExp(`^${source}$`, 'u').test(name);
}

const isExcluded = (layout, name) =>
  layout.guardExclusions.some((pattern) => matchesPattern(pattern, name));

// Top-level names are checked only when the tracked top-level names are given; an entry under a tracked top-level
// directory is not judged. `infoExcluded` holds the top-level names that this
// clone's .git/info/exclude excludes as a whole (infoExcludedRoots); they are not outside-manifest-root.
export function findWorkspaceLayoutIssues(
  entries,
  { trackedTopLevel, layout = loadWorkspaceLayout(), infoExcluded = new Set() } = {},
) {
  const retired = new Map(
    layout.retiredRoots.map((entry) => [entry.name, workspaceRoot(entry.use, layout).path]),
  );
  const manifestTop = new Set(layout.roots.map((root) => root.path.split('/')[0]));
  const issues = [];
  for (const path of entries) {
    const segments = path.split('/').filter(Boolean);
    if (retired.has(segments[0])) {
      issues.push({ path, kind: 'retired-root', hint: `use ${retired.get(segments[0])}/` });
      continue;
    }
    if (
      trackedTopLevel &&
      !trackedTopLevel.has(segments[0]) &&
      !manifestTop.has(segments[0]) &&
      !isExcluded(layout, segments[0]) &&
      !infoExcluded.has(segments[0])
    )
      issues.push({
        path,
        kind: 'outside-manifest-root',
        hint: `if it is local state of a tool the user enabled, ask the user whether to add the root to .git/info/exclude (untracked, applies to this clone only). Otherwise add the root to ${BINDING_FILE} (fields: ${layout.binding.guide}) or move the content under a manifest root`,
      });
  }
  return issues;
}

function readEntries(root, path) {
  try {
    return readdirSync(resolve(root, path), { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// Child rules of ignored manifest roots, read from the working tree: Markdown-only roots, plan unit roots (Markdown
// only outside a unit's work directory, which is never opened, and unit directories named after a declared Plan ID),
// named first-level children, first-level names that must be a Plan ID declared under the plans root and the runtime
// kinds of the state root. The top-level guard exclusions do not apply below a manifest root. `read` receives each
// directory read.
export function findWorkspaceStructureIssues(root, layout = loadWorkspaceLayout(), { read } = {}) {
  const issues = [];
  let declared;
  const declaredIds = () => (declared ??= declaredPlanIds(root).ids);
  const list = (path) => {
    read?.(path);
    return readEntries(root, path);
  };
  for (const entry of layout.roots) {
    if (entry.tracking !== 'ignored' || entry.kind !== 'directory') continue;
    const children = list(entry.path);
    if (entry.children === 'markdown-only' || entry.children === 'plan-units') {
      const rule = entry.children === 'plan-units' ? planUnitRule(layout) : undefined;
      const visit = (path, segments, entries) => {
        for (const child of entries) {
          const childPath = `${path}/${child.name}`;
          if (child.isDirectory()) {
            const place = rule && planDirectoryPlace([...segments, child.name], rule).place;
            if (place === 'work') continue;
            if (place === 'invalid') {
              issues.push({
                path: childPath,
                kind: 'plans-unit-shape',
                hint: `a plan unit is ${entry.path}/<Plan ID>/ or ${entry.path}/<umbrella>/<bounded>/ and ${rule.workDirectory} is no unit name`,
              });
              continue;
            }
            if (place === 'unit' && !declaredIds().has(child.name))
              issues.push({
                path: childPath,
                kind: 'undeclared-plan-id',
                hint: `name the unit directory after the Plan ID its ${rule.planFile} declares`,
              });
            visit(childPath, [...segments, child.name], list(childPath));
          } else if (!child.name.endsWith('.md'))
            issues.push({
              path: childPath,
              kind: 'plans-non-markdown',
              hint: rule
                ? `${entry.path} holds Markdown outside a unit's ${rule.workDirectory}/ directory`
                : `${entry.path} holds Markdown plans only`,
            });
        }
      };
      visit(entry.path, [], children);
    } else if (entry.children === 'state-kinds') {
      const kinds = [...layout.toolKinds.values()]
        .filter((kind) => kind.root === entry.id)
        .map((kind) => kind.name);
      for (const child of children)
        if (!child.isDirectory() || !kinds.includes(child.name))
          issues.push({
            path: `${entry.path}/${child.name}`,
            kind: 'state-unknown-kind',
            hint: `${entry.path} holds the runtime kinds ${kinds.join(', ')}`,
          });
    } else if (entry.children?.names) {
      const allowed = new Set([...entry.children.names, ...(entry.trackedFiles ?? [])]);
      for (const child of children)
        if (!allowed.has(child.name))
          issues.push({
            path: `${entry.path}/${child.name}`,
            kind: 'artifacts-unknown-child',
            hint: `use ${[...entry.children.names].map((name) => `${entry.path}/${name}/`).join(', ')}`,
          });
    } else if (entry.children === 'declared-plan-id') {
      for (const child of children)
        if (!declaredIds().has(child.name))
          issues.push({
            path: `${entry.path}/${child.name}`,
            kind: 'undeclared-plan-id',
            hint: `name the directory after a Plan ID declared under ${workspaceRoot('plans', layout).path}/`,
          });
    }
  }
  return issues;
}

const ignored = (root, path) =>
  spawnSync('git', ['check-ignore', '-q', '--no-index', path], { cwd: root }).status === 0;

// Ignored roots must be ignored and their tracked files not; tracked roots must not be ignored.
// A directory root is probed with a file name inside it.
export function findGitignoreIssues(root, layout = loadWorkspaceLayout()) {
  const issues = [];
  for (const entry of layout.roots) {
    const probe = entry.kind === 'directory' ? `${entry.path}/${PROBE}` : entry.path;
    const keep = (entry.trackedFiles ?? []).map((file) => `${entry.path}/${file}`);
    const wrong =
      ignored(root, probe) !== (entry.tracking === 'ignored') ||
      keep.some((path) => ignored(root, path));
    if (wrong)
      issues.push({
        path: entry.path,
        kind: 'gitignore-mismatch',
        hint: `${entry.path} is ${entry.tracking} in the manifest; .gitignore must agree`,
      });
  }
  return issues;
}

const NEGATION = 0x21;
const NEWLINE = 0x0a;

// The NUL-terminated fields of `git check-ignore -z` output; undefined when bytes follow the last NUL.
function nulFields(output) {
  const fields = [];
  let start = 0;
  for (let end = output.indexOf(0); end !== -1; end = output.indexOf(0, start)) {
    fields.push(output.subarray(start, end));
    start = end + 1;
  }
  return start === output.length ? fields : undefined;
}

// The asked names whose rule comes from this clone's .git/info/exclude. `check` is the spawnSync result (Buffer
// output) of `git check-ignore -v -n -z --stdin --no-index` over `./<name>` in the order of `names`, and `gitPath` that
// of `git rev-parse --git-path info/exclude`, both run in the repository root. A name passes only when its four fields
// (source, line, pattern, path) hold a pattern that is not empty and not a negation, the path asked, and a source equal
// byte for byte to the info/exclude path: both outputs come from the same cwd, so equal bytes name the same file and a
// relative and an absolute form are not taken as one. An exit outside 0 and 1, output not ending in NUL, a field count
// that is not four per name, or a failed or empty --git-path pass no name.
export function readInfoExcluded(names, check, gitPath) {
  const excluded = new Set();
  const fields = check.status === 0 || check.status === 1 ? nulFields(check.stdout) : undefined;
  if (fields?.length !== names.length * 4 || gitPath.status !== 0) return excluded;
  const infoExclude =
    gitPath.stdout.at(-1) === NEWLINE ? gitPath.stdout.subarray(0, -1) : gitPath.stdout;
  if (infoExclude.length === 0) return excluded;
  names.forEach((name, index) => {
    const [source, , pattern, path] = fields.slice(index * 4, index * 4 + 4);
    if (
      pattern.length > 0 &&
      pattern[0] !== NEGATION &&
      path.equals(Buffer.from(`./${name}`)) &&
      source.equals(infoExclude)
    )
      excluded.add(name);
  });
  return excluded;
}

// Top-level names that this clone's .git/info/exclude excludes as a whole. Each name is asked itself, without a
// trailing slash, so git answers whether it excludes the root (nothing below an excluded directory is opened again),
// and with `./` in front so a leading colon is not pathspec magic. A name with U+FFFD is not asked: the listing decodes
// git output as UTF-8, so the name may stand for other bytes and match a different rule. Without a name to ask, git
// is not run.
export function infoExcludedRoots(root, names) {
  const asked = [...new Set(names)].filter((name) => !name.includes('\uFFFD'));
  if (asked.length === 0) return new Set();
  const git = (args, input) =>
    spawnSync('git', args, { cwd: root, input, maxBuffer: 64 * 1024 * 1024 });
  return readInfoExcluded(
    asked,
    git(
      ['check-ignore', '-v', '-n', '-z', '--stdin', '--no-index'],
      asked.map((name) => `./${name}\0`).join(''),
    ),
    git(['rev-parse', '--git-path', 'info/exclude']),
  );
}

// `report` receives the tracked scope capacity (files and bytes of the allowlist). The outside-manifest-root
// candidates are found first, so only their top-level names are asked for their ignore source.
export function checkWorkspaceLayout(root, { report } = {}) {
  const layout = loadWorkspaceLayout();
  const scope = checkTrackedScope(root, layout);
  report?.(scope.report);
  const entries = listUntrackedEntries(root);
  const trackedTopLevel = listTrackedTopLevel(root);
  const candidates = findWorkspaceLayoutIssues(entries, { trackedTopLevel, layout })
    .filter((issue) => issue.kind === 'outside-manifest-root')
    .map((issue) => issue.path.split('/').filter(Boolean)[0]);
  return [
    ...findWorkspaceLayoutIssues(entries, {
      trackedTopLevel,
      layout,
      infoExcluded: infoExcludedRoots(root, candidates),
    }),
    ...findWorkspaceStructureIssues(root, layout),
    ...findGitignoreIssues(root, layout),
    ...scope.issues,
  ];
}

function main() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const issues = checkWorkspaceLayout(resolve(root), {
    report: (capacity) => console.log(formatCapacity(capacity)),
  });
  if (issues.length === 0) return;
  console.error('workspace layout check failed:');
  for (const issue of issues) console.error(`- ${issue.path} (${issue.kind}): ${issue.hint}`);
  console.error(
    'See .artifacts/README.md and the host adapter guide; move the content instead of deleting it.',
  );
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
