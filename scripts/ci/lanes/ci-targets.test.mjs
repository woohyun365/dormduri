import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
import {
  CI_TARGET_NAMES,
  CI_TARGETS,
  PREPARE_COMMANDS,
  PREPARE_INCLUDES,
  PROFILES,
  PROJECTS_WITHOUT_CI_TARGETS,
  ciTasks,
  isCiTask,
} from './ci-targets.mjs';
import { ciTaskCommands, commandTestFiles, testOwnership } from './test-ownership.mjs';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const graph = loadProjectGraph({ cwd: repoRoot });

test('every Nx project has CI targets in the table or is a configuration package', () => {
  assert.deepEqual(
    Object.keys(graph.nodes).sort(),
    [...Object.keys(CI_TARGETS), ...PROJECTS_WITHOUT_CI_TARGETS].sort(),
  );
});

test('every CI target of the table is a target of its project', () => {
  const missing = ciTasks().filter((task) => {
    const [project, ...name] = task.split(':');
    return !graph.nodes[project]?.data?.targets?.[name.join(':')];
  });
  assert.deepEqual(missing, []);
  assert.ok(CI_TARGET_NAMES.includes('ci:test'));
  assert.equal(isCiTask('api', 'ci:test:unit'), true);
  // The API aggregate script and the API runtime contract subset stay local commands (S6PR-Q3).
  assert.equal(isCiTask('api', 'ci:test'), false);
  assert.equal(isCiTask('api', 'ci:test:runtime-config-health-contract'), false);
});

test('every CI target names a known profile and preparation', () => {
  for (const [project, targets] of Object.entries(CI_TARGETS))
    for (const [name, target] of Object.entries(targets)) {
      assert.ok(PROFILES.includes(target.profile), `${project}:${name} profile ${target.profile}`);
      if (target.prepare !== undefined)
        assert.ok(Object.hasOwn(PREPARE_COMMANDS, target.prepare), `${project}:${name} prepare`);
      if (target.install !== undefined) assert.equal(target.install, 'none', `${project}:${name}`);
    }
});

// A CI checkout has no build output. The libraries the shared build builds (the root `shared:build` filters) import the
// packages by name, whose entry is the built dist, so each of their CI targets runs after the shared preparation, as the
// earlier Shared contract gate built them once before its checks.
test('the CI targets of the libraries the shared build builds run after that build', () => {
  const script = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
    .scripts['shared:build'];
  assert.equal(PREPARE_COMMANDS.shared, 'pnpm shared:build');
  const filters = [...script.matchAll(/--filter\s+"?([^"\s]+)"?/gu)].map((match) => match[1]);
  assert.ok(filters.length > 0, `shared:build filters (${script})`);
  const built = (project) =>
    filters.some((filter) =>
      new RegExp(
        `^${filter.replace(/[.+?^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '.*')}$`,
        'u',
      ).test(project),
    );
  const libraries = Object.keys(CI_TARGETS).filter(built);
  assert.deepEqual(libraries.sort(), [
    '@repo/account-contract',
    '@repo/legal-contract',
    '@repo/legal-util',
    '@repo/moderation-util',
    '@repo/notifications-contract',
    '@repo/product-metrics-contract',
    '@repo/profile-contract',
    '@repo/profile-util',
    '@repo/safety-contract',
    '@repo/safety-util',
    '@repo/shared',
  ]);
  for (const project of libraries)
    for (const [name, target] of Object.entries(CI_TARGETS[project])) {
      const prepares = target.prepare
        ? [target.prepare, ...(PREPARE_INCLUDES[target.prepare] ?? [])]
        : [];
      assert.ok(prepares.includes('shared'), `${project}:${name} runs without the shared build`);
    }
});

// A row runs a preparation once and skips the ones another preparation includes (PREPARE_INCLUDES), so a preparation that
// includes the shared build builds every library the root `shared:build` filters: the two cross-app e2e rows run only the
// backoffice API preparation and then start the user API, which imports those libraries by their built dist.
test('a preparation that includes the shared build builds every library the shared build builds', () => {
  const rootScripts = JSON.parse(
    readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
  ).scripts;
  const filtersOf = (script) =>
    [...script.matchAll(/--filter\s+"?([^"\s]+)"?/gu)].map((match) => match[1]);
  const sharedFilters = filtersOf(rootScripts['shared:build']);
  assert.ok(sharedFilters.length > 0, 'shared:build filters');
  const includers = Object.entries(PREPARE_INCLUDES).filter(([, included]) =>
    included.includes('shared'),
  );
  assert.ok(includers.length > 0, 'preparations that include the shared build');
  for (const [name] of includers) {
    const rootScript = /^pnpm (\S+)$/u.exec(PREPARE_COMMANDS[name])?.[1];
    assert.ok(rootScript, `${name} prepare command (${PREPARE_COMMANDS[name]})`);
    const directory = /^pnpm --dir (\S+) ci:prepare$/u.exec(rootScripts[rootScript] ?? '')?.[1];
    assert.ok(directory, `${rootScript} (${rootScripts[rootScript]})`);
    const prepare = JSON.parse(
      readFileSync(new URL(`../../../${directory}/package.json`, import.meta.url), 'utf8'),
    ).scripts['ci:prepare'];
    const filters = filtersOf(prepare);
    const missing = sharedFilters.filter((filter) => !filters.includes(filter));
    assert.deepEqual(missing, [], `${directory} ci:prepare`);
  }
});

// Without an externalDependencies input Nx hashes every external package of the workspace into the target, so a lockfile
// change would select every CI target. Project inputs replace the nx.json targetDefaults, so the resolved inputs of each
// target must carry the entry.
test('every CI target declares its external dependencies', () => {
  const missing = ciTasks().filter((task) => {
    const [project, ...name] = task.split(':');
    const inputs = graph.nodes[project].data.targets[name.join(':')].inputs;
    return (
      !Array.isArray(inputs) ||
      !inputs.some(
        (input) => input && typeof input === 'object' && Array.isArray(input.externalDependencies),
      )
    );
  });
  assert.deepEqual(missing, []);
});

// Nx selects a task by its inputs, not by the task graph, so a CI target that runs another project's target (the
// backoffice Web e2e starts the backoffice API build) reads that project's production files and those of its
// dependencies unless the project graph already makes it a dependency (S6PR-Q11).
test('a CI target that runs another project reads that project and its dependencies', () => {
  const missing = [];
  for (const task of ciTasks()) {
    const [project, ...name] = task.split(':');
    const target = graph.nodes[project].data.targets[name.join(':')];
    const dependencies = new Set((graph.dependencies[project] ?? []).map((edge) => edge.target));
    const others = (target.dependsOn ?? []).flatMap((entry) =>
      typeof entry === 'object' && Array.isArray(entry.projects) ? entry.projects : [],
    );
    for (const other of new Set(others)) {
      if (other === project || (dependencies.has(other) && target.inputs.includes('^production')))
        continue;
      const reads = (withDependencies) =>
        target.inputs.some(
          (input) =>
            input?.input === 'production' &&
            [input.projects].flat().includes(other) &&
            Boolean(input.dependencies) === withDependencies,
        );
      if (!reads(false) || !reads(true)) missing.push(`${task} -> ${other}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every tracked test file runs in exactly one CI target', () => {
  const { testFiles, unowned, duplicated, untracked, owners } = testOwnership(
    repoRoot,
    ciTaskCommands(repoRoot, graph, CI_TARGETS),
  );
  assert.ok(testFiles.length > 900, `the scan must see the tracked tests (${testFiles.length})`);
  assert.deepEqual(unowned, [], 'tests that no CI target runs');
  assert.deepEqual(duplicated, [], 'tests that more than one CI target runs');
  assert.deepEqual(untracked, [], 'files a CI target runs that are not tracked');
  // The infra component tests (the script tests and the TypeScript contract specs) run once, each in the test target of
  // the component that holds it.
  const infra = [...owners].filter(([file]) => /^infra\/[^/]+\/(?:scripts|test)\//u.test(file));
  assert.equal(infra.length, 64);
  for (const [file, ids] of infra)
    assert.deepEqual(ids, [`infra-${file.split('/')[1]}:ci:test`], file);
});

test('test commands resolve through pnpm scripts, sh -c, timed commands and the policy runners', () => {
  const context = { repoRoot };
  // The local static check runs every infra component test (infra/vitest.config.ts).
  const infraStatic = commandTestFiles(context, '.', 'pnpm infra:check:static');
  assert.equal(infraStatic.length, 64);
  assert.deepEqual(
    commandTestFiles(context, '.', 'node infra/tooling/scripts/check/run.mjs --static-checks'),
    [],
  );
  const timed = commandTestFiles(
    context,
    '.',
    "node scripts/ci/lanes/run-timed-command.mjs --scope=Web --stage=unit -- sh -c 'pnpm --dir apps/web ci:test:contracts'",
  );
  assert.deepEqual(timed.sort(), [
    'apps/web/test/contracts/home-dashboard-e2e-fixture.test.mjs',
    'apps/web/test/contracts/prepare-next-standalone.test.mjs',
    'apps/web/test/contracts/web-vitest-project-ownership.test.mjs',
  ]);
  assert.deepEqual(commandTestFiles(context, 'apps/web', 'eslint && next build'), []);
  assert.throws(
    () => commandTestFiles(context, 'apps/web', 'npx vitest run'),
    /unsupported test command/u,
  );
});
