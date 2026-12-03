import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { discoverSuiteTests, TREE_WIDE_AGENT_TESTS } from './repo-policy-test-files.mjs';
import { affectedTasks, tasksByFile } from './task-affected.mjs';

// The target inputs that replace the classifier's hand lists are checked here by Nx itself: each path must select the
// CI task whose test reads it (nx affected --files --explain, the same task-level affected that pull request CI runs).
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const repoPath = (path) => relative(repoRoot, path).split(sep).join('/');
const tracked = new Set(
  execFileSync('git', ['ls-files'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean),
);
const selected = (files) => tasksByFile(affectedTasks({ files, cwd: repoRoot }));

const AGENT_TASK = 'agent-workflow:ci:test';
const REPO_POLICY_TASK = 'ci-tooling:ci:test';
const agentProject = JSON.parse(
  readFileSync(resolve(repoRoot, 'scripts/ci/agents/project.json'), 'utf8'),
);
const agentInputs = agentProject.targets['ci:test'].inputs;

// Product files that agent workflow tests read: files the agent suite (tests, helpers and fixtures under its directory)
// names by repository path, and files a development document links (the document graph test reads link targets).
// Directory names are routing examples, not reads.
function agentNamedProductFiles() {
  const suite = discoverSuiteTests(repoRoot, 'agent-workflow');
  const sources = [...tracked].filter(
    (path) =>
      path.startsWith('scripts/ci/agents/') &&
      (!path.endsWith('.test.mjs') || suite.includes(path)),
  );
  const named = new Set();
  for (const source of sources)
    for (const match of readFileSync(resolve(repoRoot, source), 'utf8').matchAll(
      /['`"]((?:apps|packages)\/[^'`"\s]+)['`"]/gu,
    ))
      if (tracked.has(match[1])) named.add(match[1]);
  for (const document of [...tracked].filter(
    (path) => path.startsWith('docs/development/') && path.endsWith('.md'),
  ))
    for (const match of readFileSync(resolve(repoRoot, document), 'utf8').matchAll(
      /\]\(([^)#\s]+)(?:#[^)]*)?\)/gu,
    )) {
      const target = repoPath(resolve(repoRoot, dirname(document), match[1]));
      if (/^(?:apps|packages)\//u.test(target) && tracked.has(target)) named.add(target);
    }
  return [...named].sort();
}

test('every product file that the agent workflow tests name or a development document links selects the agent workflow target', () => {
  const named = agentNamedProductFiles();
  assert.ok(named.length > 0, 'the scan must find product files named by the agent suite');
  const tasks = selected(named);
  assert.deepEqual(
    named.filter((path) => !tasks.get(path)?.has(AGENT_TASK)),
    [],
    'add these files to the agent-workflow ci:test inputs (scripts/ci/agents/project.json)',
  );
});

test('the product file inputs of the agent workflow target are tracked product files', () => {
  const files = agentInputs
    .filter((input) => typeof input === 'string' && input.startsWith('{workspaceRoot}/'))
    .map((input) => input.slice('{workspaceRoot}/'.length))
    .filter((path) => /^(?:apps|packages)\//u.test(path));
  assert.ok(files.length > 0);
  for (const path of files) {
    if (path.endsWith('/**/*')) {
      const prefix = path.slice(0, -'**/*'.length);
      assert.ok(
        [...tracked].some((file) => file.startsWith(prefix)),
        `${prefix} has no tracked file`,
      );
    } else assert.ok(tracked.has(path), `${path} is not tracked`);
  }
});

// The agent workflow tests read the documentation and repository support files that the repository policy target reads,
// so a change to any of them selects both (the classifier rule "the agent workflow lane follows the repo-policy lane").
// A tree-wide agent test belongs to the nested agent-workflow project but runs in the repository policy target, whose
// inputs name it.
test('repository policy paths select the agent workflow target, and a tree-wide agent test selects the policy target', () => {
  const policyPaths = [
    'docs/development/ci/ci-surface-ownership.md',
    'scripts/README.md',
    '.github/workflows/ci.yml',
    'scripts/ci/lanes/run-repo-policy.mjs',
    'scripts/artifacts/paths.mjs',
    'scripts/git/branch-readiness.mjs',
    'renovate.json',
    'pnpm-lock.yaml',
  ];
  const tasks = selected([...policyPaths, ...TREE_WIDE_AGENT_TESTS]);
  for (const path of policyPaths) {
    assert.ok(tasks.get(path)?.has(AGENT_TASK), `${path} must select ${AGENT_TASK}`);
    assert.ok(tasks.get(path)?.has(REPO_POLICY_TASK), `${path} must select ${REPO_POLICY_TASK}`);
  }
  for (const path of TREE_WIDE_AGENT_TESTS)
    assert.ok(tasks.get(path)?.has(REPO_POLICY_TASK), `${path} must select ${REPO_POLICY_TASK}`);
});

test('product files the agent workflow tests do not read select no agent workflow target', () => {
  const tasks = selected(['apps/web/src/app/page.tsx', 'apps/api/src/auth/auth.controller.ts']);
  for (const [path, found] of tasks) assert.equal(found.has(AGENT_TASK), false, path);
});
