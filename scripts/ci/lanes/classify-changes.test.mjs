import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
import { CI_TARGETS } from './ci-targets.mjs';
import {
  changedPathsForComparison,
  classifyChanges,
  eventComparisonHints,
  FORMATTING_CHANGED_PATH_LIMIT,
  formattingScope,
  summarizeChangedPaths,
} from './classify-changes.mjs';

// The comparison, changed paths and formatting scope of a CI run, and the policy suite lanes the agent review runner reads.
// The rows a change selects are checked in ci-plan.test.mjs and target-inputs.test.mjs.
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const surfaceDocPath = 'docs/development/ci/ci-surface-ownership.md';

function codeSpans(cell) {
  return [...cell.matchAll(/`([^`]+)`/gu)].map((match) => match[1]);
}

test('uses pull request base and head commits as the primary comparison hints', () => {
  assert.deepEqual(
    eventComparisonHints({
      eventName: 'pull_request',
      githubSha: 'merge-sha',
      event: {
        pull_request: {
          base: { sha: 'base-sha', ref: 'main' },
          head: { sha: 'head-sha' },
        },
      },
    }),
    { base: 'base-sha', head: 'head-sha', baseRef: 'main' },
  );
});

test('uses push before and after commits before falling back to merge-base', () => {
  assert.deepEqual(
    eventComparisonHints({
      eventName: 'push',
      githubSha: 'workflow-sha',
      event: {
        before: 'before-sha',
        after: 'after-sha',
        repository: { default_branch: 'main' },
      },
    }),
    { base: 'before-sha', head: 'after-sha', baseRef: 'main' },
  );
});

test('bounds changed path output while preserving the total count', () => {
  const paths = Array.from({ length: 103 }, (_, index) => `docs/change-${index}.md`);

  assert.deepEqual(summarizeChangedPaths(paths), {
    changed_path_count: 103,
    changed_paths_json: JSON.stringify(paths.slice(0, 100)),
    changed_paths_truncated: true,
  });
});

test('formatting configuration changes at any depth select the full formatting check', () => {
  for (const path of [
    '.prettierrc',
    '.prettierrc.json',
    'apps/web/.prettierrc.yaml',
    'prettier.config.mjs',
    'packages/shared/prettier.config.ts',
    '.prettierignore',
    '.gitignore',
    '.gitattributes',
    'apps/web/.gitattributes',
    '.editorconfig',
    'apps/api/.editorconfig',
    'package.json',
    'apps/web/package.json',
    'packages/shared/package.yaml',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ]) {
    assert.equal(formattingScope([path]), 'full', path);
    assert.equal(formattingScope(['docs/README.md', path]), 'full', `docs/README.md + ${path}`);
  }
});

test('every formatting configuration file in the surface document selects the full check', async () => {
  const section = (await readFile(`${repoRoot}${surfaceDocPath}`, 'utf8'))
    .split(/^## /mu)
    .find((part) => part.startsWith('Formatting 검사 범위'));
  assert.ok(section, `${surfaceDocPath} must keep the "Formatting 검사 범위" section`);
  const files = section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .flatMap((line) => codeSpans(line.split('|')[1]));
  assert.ok(files.length >= 10, 'the formatting table must list the configuration files');
  for (const file of files) {
    const path = file.replace('*', file.startsWith('prettier.config') ? 'mjs' : 'json');
    assert.equal(formattingScope([path]), 'full', path);
  }
});

test('other changes select only the changed files for the formatting check', () => {
  for (const paths of [
    ['docs/README.md'],
    ['apps/web/src/app/[id]/page.tsx', 'scripts/ci/lanes/classify-changes.mjs'],
    ['.github/workflows/ci.yml'],
    ['docs/prettierrc-notes.md', 'apps/web/package.json.md', 'scripts/ci/editorconfig.mjs'],
  ]) {
    assert.equal(formattingScope(paths), 'changed', paths.join(', '));
  }
});

// The scope itself only knows the formatting configuration; the CI plan keeps the full check for a path that no CI target
// input covers (ci-plan.test.mjs).
test('a path outside the formatting configuration keeps the changed-file check at this level', () => {
  assert.equal(formattingScope(['future-surface/prettier-plugin.mjs']), 'changed');
  assert.equal(formattingScope(['packages/tsconfig/base.json']), 'changed');
});

test('an empty or oversized change list keeps the full formatting check', () => {
  const paths = (count) => Array.from({ length: count }, (_, index) => `docs/change-${index}.md`);
  assert.equal(formattingScope([]), 'full');
  assert.equal(formattingScope(paths(FORMATTING_CHANGED_PATH_LIMIT)), 'changed');
  assert.equal(formattingScope(paths(FORMATTING_CHANGED_PATH_LIMIT + 1)), 'full');
});

function temporaryRepository() {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-classify-changes-'));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-q');
  git('config', 'user.email', 'ci@example.invalid');
  git('config', 'user.name', 'CI');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'diff.renames', 'true');
  const write = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  return { root, git, write, commit };
}

test('changed paths list deletions and both sides of a rename for the plan and formatting', () => {
  const repository = temporaryRepository();
  try {
    repository.write('apps/web/src/moved.ts', 'export const moved = 1;\n');
    repository.write('apps/api/src/removed.ts', 'export const removed = 1;\n');
    repository.write('docs/kept.md', '# Kept\n');
    const base = repository.commit('base');
    renameSync(
      join(repository.root, 'apps/web/src/moved.ts'),
      join(repository.root, 'docs/moved.ts'),
    );
    rmSync(join(repository.root, 'apps/api/src/removed.ts'));
    repository.write('docs/kept.md', '# Kept\n\nEdited.\n');
    const head = repository.commit('head');
    assert.match(
      repository.git('diff', '--name-status', base, head),
      /^R100\tapps\/web\/src\/moved\.ts/mu,
      'the fixture must be a rename under diff.renames',
    );

    const paths = changedPathsForComparison({ base, head }, repository.root);
    assert.deepEqual(paths.toSorted(), [
      'apps/api/src/removed.ts',
      'apps/web/src/moved.ts',
      'docs/kept.md',
      'docs/moved.ts',
    ]);
    assert.equal(formattingScope(paths), 'changed');
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

// The agent review runner's selector sends a test it leaves out to the CI only when classifyChanges says the CI runs the
// lane of the test's suite (Owner S6PR-Q16·Q17). The CI runs each policy suite in several tasks, so a lane is on only when
// every task that runs a test of the suite is selected. The tasks of a suite are read here from the suite a target's
// command names; classifyChanges reads the test files each policy runner task runs.
test('a policy suite lane is on only when every CI task that runs part of the suite is selected', () => {
  const graph = loadProjectGraph({ cwd: repoRoot });
  const tasks = Object.entries(CI_TARGETS).flatMap(([project, targets]) =>
    Object.keys(targets).map((target) => ({
      id: `${project}:${target}`,
      command: graph.nodes[project]?.data?.targets?.[target]?.options?.command ?? '',
    })),
  );
  const suiteTasks = (suite) =>
    tasks
      .filter(({ command }) => command.includes(`run-repo-policy.mjs --suite ${suite}`))
      .map(({ id }) => id);
  const lanes = {
    repoPolicy: suiteTasks('repo-policy'),
    agentWorkflow: suiteTasks('agent-workflow'),
  };
  assert.ok(
    lanes.repoPolicy.length > 1,
    `the repository policy suite runs in parts (${lanes.repoPolicy})`,
  );
  assert.equal(lanes.agentWorkflow.length, 1);
  // A fake `nx affected --explain` that selects the given tasks for the changed path.
  const nx = (selected) => () =>
    JSON.stringify({
      affected: Object.fromEntries(
        selected.map((task) => [task, [{ kind: 'input-file', file: 'docs/sample.md' }]]),
      ),
    });
  const classify = (selected) => classifyChanges(['docs/sample.md'], { run: nx(selected), graph });
  const all = tasks.map(({ id }) => id);
  assert.deepEqual(classify(all), { repoPolicy: true, agentWorkflow: true });
  assert.deepEqual(classify([]), { repoPolicy: false, agentWorkflow: false });
  for (const left of all) {
    const expected = Object.fromEntries(
      Object.entries(lanes).map(([lane, ids]) => [lane, !ids.includes(left)]),
    );
    assert.deepEqual(classify(all.filter((task) => task !== left)), expected, `without ${left}`);
  }
  assert.deepEqual(classifyChanges([], { graph }), { repoPolicy: false, agentWorkflow: false });
});

// The same reading against Nx: an agent workflow path selects the agent workflow target and only some of the repository
// policy suite's tasks, a CI plan module selects every policy task, and a product path (tracked or new) selects none.
test('the policy suite lanes of real paths follow the CI task selection', () => {
  const graph = loadProjectGraph({ cwd: repoRoot });
  const cases = {
    'scripts/agents/common/evidence-selector.mjs': { repoPolicy: false, agentWorkflow: true },
    'scripts/ci/lanes/ci-plan.mjs': { repoPolicy: true, agentWorkflow: true },
    'apps/web/src/app/error.tsx': { repoPolicy: false, agentWorkflow: false },
    'apps/web/src/app/policy-lane-sample/page.tsx': { repoPolicy: false, agentWorkflow: false },
  };
  for (const [path, expected] of Object.entries(cases))
    assert.deepEqual(classifyChanges([path], { graph }), expected, path);
});

// Nx answers the CI tasks of a path, so a checkout without the installed workspace gets a refusal instead of an answer (the
// CI agent workflow row installs nothing; the selector reads a refusal as an unreadable adapter, Owner S6PR-Q18).
test('classifyChanges refuses a checkout without the installed workspace', () => {
  const root = mkdtempSync(join(tmpdir(), 'classify-no-nx-'));
  try {
    const refusal = /needs the installed workspace: node_modules\/\.bin\/nx is missing/u;
    assert.throws(() => classifyChanges(['docs/sample.md'], { cwd: root }), refusal);
    assert.throws(
      () => classifyChanges(['docs/sample.md'], { cwd: root, run: () => '{}' }),
      refusal,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
