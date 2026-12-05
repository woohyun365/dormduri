#!/usr/bin/env node

import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { discoverPlans, readPlan } from '../common/plan-store.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const args = parseArgs(process.argv.slice(2));

if (args.fresh && args.resume) fail('Choose either --fresh or --resume.');
if (args.plan && !args.resume) fail('--plan requires --resume.');

const mode = args.resume ? 'resume' : 'fresh';
const branch = resolveBranch();
const head = git(['rev-parse', 'HEAD']);
const statusLines = statusRecords(
  git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { trim: false }),
);
const workingTree = classifyChanges(statusLines);
const changeLimit = 100;

const planDiscovery = discoverPlans(repoRoot);

const result = {
  schemaVersion: 2,
  readOnly: true,
  mode,
  repository: {
    root: repoRoot,
    branch,
    head,
    dirty: statusLines.length > 0,
    changes: statusLines.slice(0, changeLimit),
    omittedChangeCount: Math.max(0, statusLines.length - changeLimit),
    stagedPaths: workingTree.staged.slice(0, changeLimit),
    unstagedPaths: workingTree.unstaged.slice(0, changeLimit),
    untrackedPaths: workingTree.untracked.slice(0, changeLimit),
  },
  activePlans: planDiscovery.plans.map(({ path, status }) => ({ path, status })),
  planDiscovery: {
    complete: planDiscovery.complete,
    issues: planDiscovery.issues,
    identityComplete: planDiscovery.identityComplete,
    identityIssues: planDiscovery.identityIssues,
  },
  canonicalVerification: [
    'pnpm test:repo-policy',
    'pnpm api:check',
    'pnpm web:check',
    'pnpm infra:check:static',
  ],
  sourcePriority: [
    'current-user-request',
    'branch-head-working-tree',
    'tracked-code-contract-test',
    'tracked-policy-architecture-runbook',
    'active-plan-checkpoint',
    'local-memory-history',
  ],
  resume: mode === 'resume' ? buildResumeSummary(args.plan) : null,
  next:
    mode === 'resume'
      ? 'Verify the selected checkpoint against code, tests, git history, and the latest user request.'
      : 'Inspect only files directly related to the current request; do not load local memory by default.',
};

if (args.json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} else {
  printText(result);
}

function parseArgs(argv) {
  const parsed = { fresh: false, resume: false, json: false, plan: undefined };
  let separatorSeen = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    // Package runners can forward one separator after default --json flags.
    if (argument === '--' && !separatorSeen) separatorSeen = true;
    else if (argument === '--fresh') parsed.fresh = true;
    else if (argument === '--resume') parsed.resume = true;
    else if (argument === '--json') parsed.json = true;
    else if (argument === '--plan') {
      parsed.plan = argv[index + 1];
      index += 1;
      if (!parsed.plan) fail('--plan requires a repository-relative path.');
    } else {
      fail(`Unknown option: ${argument}`);
    }
  }

  return parsed;
}

function buildResumeSummary(planInput) {
  const selected = planInput ? resolveRepositoryPath(planInput) : null;
  const planBinding = selected?.binding ?? null;
  const metadata = planBinding
    ? {
        id: planBinding.id ?? null,
        idState: planBinding.id ? 'valid' : 'unknown',
        status: planBinding.status ?? 'unknown',
      }
    : unknownMetadata();
  const taskId = metadata.idState === 'valid' ? metadata.id : null;
  const info = { taskId: /^[a-z0-9][a-z0-9-]*$/u.test(taskId ?? '') ? taskId : null };
  info.taskIdSource = info.taskId ? 'plan-id' : 'unknown';
  const limitations = [];
  if (planBinding && planBinding.state !== 'active')
    limitations.push('plan-not-active', ...planBinding.reasons);
  if (!selected) limitations.push('no-selected-plan');
  else if (!selected.exists) limitations.push('selected-plan-missing');
  if (metadata.status === 'unknown' || !info.taskId) limitations.push('plan-metadata-unknown');
  return {
    plan: selected ? { path: selected.path, exists: selected.exists } : null,
    planBinding,
    diagnostics: {
      taskId: info.taskId,
      taskIdSource: info.taskIdSource,
      planStatus: metadata.status,
      limitations: [...new Set(limitations)],
    },
    warning:
      'Local pointers are hints only; current request and working-tree evidence have higher authority.',
  };
}

// Porcelain -z preserves both columns and literal paths. R/C records carry a second
// source-path token; only the destination belongs in the current path collections.
function statusRecords(raw) {
  const tokens = raw.split('\0');
  const records = [];
  for (let index = 0; index < tokens.length; index++) {
    const record = tokens[index];
    if (!record) continue;
    records.push(record);
    if (/[RC]/u.test(record.slice(0, 2))) index++;
  }
  return records;
}

function classifyChanges(lines) {
  const result = { staged: [], unstaged: [], untracked: [] };
  for (const line of lines) {
    const status = line.slice(0, 2);
    const path = line.slice(3);
    if (status === '??') result.untracked.push(path);
    else {
      if (status[0] !== ' ') result.staged.push(path);
      if (status[1] !== ' ') result.unstaged.push(path);
    }
  }
  return result;
}

function unknownMetadata() {
  return { id: null, idState: 'unknown', status: 'unknown' };
}

function planOwner(input) {
  if (typeof input !== 'string') return null;
  if (input.startsWith('.plans/')) return '.plans';
  return null;
}

function resolveRepositoryPath(input) {
  const owner = planOwner(input);
  if (!owner) fail('--plan must point safely inside .plans/.');
  const binding = readPlan(repoRoot, input);
  if (binding?.state === 'unsafe') fail('--plan must point safely inside .plans/.');
  const inspected = inspectPath(input, owner);
  if (!inspected.safe) fail('--plan must point safely inside .plans/.');
  return { ...inspected, binding };
}

// Check every component before opening a body, including symlinked owner directories.
function inspectPath(input, owner) {
  if (typeof input !== 'string' || !input || isAbsolute(input)) return { safe: false };
  const absolute = resolve(repoRoot, input);
  const path = relative(repoRoot, absolute);
  if (
    !path ||
    path === '..' ||
    path.startsWith(`..${sep}`) ||
    (path !== owner && !path.startsWith(`${owner}/`))
  )
    return { safe: false };
  const parts = path.split(sep);
  let current = repoRoot;
  try {
    for (let index = 0; index < parts.length; index++) {
      current = resolve(current, parts[index]);
      const stat = lstatSync(current);
      if (
        stat.isSymbolicLink() ||
        (index < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())
      )
        return { safe: false };
    }
    const actual = relative(realpathSync(repoRoot), realpathSync(absolute));
    if (actual !== path) return { safe: false };
    return { safe: true, exists: true, path, absolute };
  } catch (error) {
    return error.code === 'ENOENT'
      ? { safe: true, exists: false, path, absolute }
      : { safe: false };
  }
}

// Preflight only reads: no git call takes the optional index lock another session may need (registry S62).
function git(commandArgs, { trim = true } = {}) {
  const result = spawnSync('git', commandArgs, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  });
  if (result.status !== 0) fail(result.stderr.trim() || `git ${commandArgs.join(' ')} failed`);
  return trim ? result.stdout.trim() : result.stdout;
}

function resolveBranch() {
  const symbolicBranch = git(['branch', '--show-current']);
  if (symbolicBranch) return symbolicBranch;

  return process.env.GITHUB_HEAD_REF?.trim() || process.env.GITHUB_REF_NAME?.trim() || 'detached';
}

function printText(summary) {
  process.stdout.write(
    [
      `mode: ${summary.mode}`,
      `branch: ${summary.repository.branch}`,
      `HEAD: ${summary.repository.head}`,
      `working tree: ${summary.repository.dirty ? `${summary.repository.changes.length} visible change(s)` : 'clean'}`,
      summary.next,
    ].join('\n') + '\n',
  );
}

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}
