import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { lanesForProjects, loadProjectGraph, projectsForFiles } from './affected-projects.mjs';
import { discoverSuiteTests } from './repo-policy-test-files.mjs';
import {
  AGENT_TEST_PRODUCT_INPUTS,
  API_TEST_REPOSITORY_INPUTS,
  changedPathsForComparison,
  classifyChanges,
  classifyComparison,
  classifyGithubEvent,
  eventComparisonHints,
  FORMATTING_CHANGED_PATH_LIMIT,
  formattingScope,
  INFRA_CONTRACT_REPOSITORY_INPUTS,
  isApiTestFile,
  isIntendedFanOut,
  NX_PRODUCT_LANES,
  REPO_POLICY_PLAYWRIGHT_CONFIGS,
  STATIC_PAGE_WEB_SOURCES,
  summarizeChangedPaths,
  WEB_TEST_API_SEED_FILES,
  withProjectLanes,
} from './classify-changes.mjs';

const fixtureUrl = new URL('./fixtures/change-impact-cases.json', import.meta.url);
const cases = JSON.parse(await readFile(fixtureUrl, 'utf8'));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const surfaceDocPath = 'docs/development/ci/ci-surface-ownership.md';
const LANES = [
  'web',
  'api',
  'backoffice',
  'shared',
  'e2e',
  'storybook',
  'infra',
  'repoPolicy',
  'agentWorkflow',
];
const STATUSES = ['분류됨', '의도한 fan-out', 'Nx 판정 fan-out'];
const tracked = new Set(
  execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' }).split('\0'),
);
// The project graph of this tree. CI adds the lanes of the projects Nx marks as affected to the path-rule lanes
// (classifyComparison); for files inside project roots those are the owning project and its dependents.
const graph = loadProjectGraph({ cwd: repoRoot });
function ciLanes(paths) {
  return withProjectLanes(classifyChanges(paths), lanesForProjects(projectsForFiles(graph, paths)));
}

function codeSpans(cell) {
  return [...cell.matchAll(/`([^`]+)`/gu)].map((match) => match[1]);
}

function surfaceTable(markdown) {
  const surfaces = codeSpans(
    markdown.split(/^## /mu).find((section) => section.startsWith('표면 정의')) ?? '',
  ).filter((name) => /^[A-Z]/u.test(name));
  const section = markdown.split(/^## /mu).find((part) => part.startsWith('경로 family 표'));
  assert.ok(section, `${surfaceDocPath} must keep the "경로 family 표" section`);
  const rows = section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    )
    .map(([family, surface, lanes, status, owner, examples]) => ({
      family,
      surface,
      lanes,
      status,
      owner,
      examples: codeSpans(examples ?? ''),
    }));
  return { surfaces, rows };
}

function expectedLanes(cell) {
  if (cell === '전체') return Object.fromEntries(LANES.map((lane) => [lane, true]));
  const names = codeSpans(cell);
  for (const name of names) assert.ok(LANES.includes(name), `unknown lane ${name}`);
  return Object.fromEntries(LANES.map((lane) => [lane, names.includes(lane)]));
}

for (const fixture of cases) {
  test(`classifies ${fixture.name} changes without unrelated product lanes`, () => {
    assert.deepEqual(ciLanes(fixture.paths), fixture.expected);
  });
}

test('keeps an empty comparison visible through the repo-policy lane', () => {
  assert.deepEqual(classifyChanges([]), {
    web: false,
    api: false,
    backoffice: false,
    shared: false,
    e2e: false,
    storybook: false,
    infra: false,
    repoPolicy: true,
    agentWorkflow: true,
  });
});

test('tracked Claude project adapter files select policy checks without unrelated product lanes', () => {
  for (const paths of [
    ['.gitignore', 'CLAUDE.md', '.claude/agents/knu_explorer.md'],
    ['.claude/agents/knu_executor_xhigh.md'],
    ['.claude/settings.json'],
    ['.claude/skills/knu-review/SKILL.md'],
  ]) {
    assert.deepEqual(classifyChanges(paths), {
      web: false,
      api: false,
      backoffice: false,
      shared: false,
      e2e: false,
      storybook: false,
      infra: false,
      repoPolicy: true,
      agentWorkflow: true,
    });
  }
});

// Project paths (apps, packages, e2e) select no product lane through the path rules: the Nx project graph selects the
// owning project and its dependents (scripts/ci/lanes/affected-projects.mjs). The rules keep the other lanes a project
// file feeds, and the paths stay matched, so they never fall into the unknown-path fail-open.
test('project paths get their product lanes from the Nx project graph, not from path rules', () => {
  for (const [path, lanes] of [
    ['apps/web/src/app/page.tsx', ['web', 'e2e']],
    ['apps/api/src/main.ts', ['api', 'e2e']],
    ['apps/backoffice-api/src/main.ts', ['backoffice', 'e2e']],
    ['apps/backoffice-web/src/proxy.ts', ['backoffice', 'e2e']],
    ['apps/backoffice-web/e2e/support/totp.ts', ['backoffice', 'e2e']],
    ['e2e/legal.spec.ts', ['e2e']],
    ['packages/shared/package.json', ['web', 'api', 'backoffice', 'shared', 'e2e']],
    ['packages/legal/contract/package.json', ['web', 'api', 'backoffice', 'shared', 'e2e']],
    ['packages/legal/util/src/timeline.ts', ['web', 'api', 'backoffice', 'shared', 'e2e']],
    ['packages/database/package.json', ['api', 'backoffice', 'e2e']],
  ]) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    assert.deepEqual(
      NX_PRODUCT_LANES.filter((lane) => classifyChanges([path])[lane]),
      [],
      `${path}: no path rule selects a product lane`,
    );
    assert.equal(formattingScope([path]), path.endsWith('package.json') ? 'full' : 'changed', path);
    assert.deepEqual(
      NX_PRODUCT_LANES.filter((lane) => ciLanes([path])[lane]),
      lanes,
      `${path}: the Nx graph selects the project and its dependents`,
    );
  }
  // A tsconfig package change reaches the shared and database packages through their implicit dependencies.
  assert.ok(Object.values(ciLanes(['packages/tsconfig/base.json'])).every(Boolean));
});

test('the CI lanes are the path-rule lanes plus the lanes of the Nx affected projects', () => {
  const calls = [];
  const affected = ({ base, head, cwd }) => {
    calls.push({ base, head, cwd });
    return ['api', 'e2e', '@repo/database'];
  };
  const result = classifyComparison({
    base: 'base-sha',
    head: 'head-sha',
    changedPaths: ['packages/database/prisma/schema.prisma', 'scripts/README.md'],
    cwd: '/repo',
    affected,
  });
  assert.deepEqual(calls, [{ base: 'base-sha', head: 'head-sha', cwd: '/repo' }]);
  assert.deepEqual(result.affectedProjects, ['api', 'e2e', '@repo/database']);
  assert.equal(result.affectedFailed, false);
  assert.deepEqual(result.classification, {
    web: false,
    api: true,
    backoffice: false,
    shared: false,
    e2e: true,
    storybook: false,
    infra: false,
    repoPolicy: true,
    agentWorkflow: true,
  });
});

// A lockfile-only change (a Renovate update) no longer fans out to every product lane: Nx marks only the projects whose
// resolved dependencies changed (nx.json projectsAffectedByDependencyUpdates "auto"); the surface lanes stay.
test('a lockfile-only change selects only the product lanes of the projects Nx marks', () => {
  const { classification } = classifyComparison({
    base: 'base-sha',
    head: 'head-sha',
    changedPaths: ['pnpm-lock.yaml'],
    affected: () => ['api', 'e2e'],
  });
  assert.deepEqual(classification, {
    web: false,
    api: true,
    backoffice: false,
    shared: false,
    e2e: true,
    storybook: true,
    infra: true,
    repoPolicy: true,
    agentWorkflow: true,
  });
  assert.equal(isIntendedFanOut('pnpm-lock.yaml'), true);
});

test('a failed Nx run or a project without a lane keeps every lane like a failed classification', () => {
  for (const affected of [
    () => {
      throw new Error('nx exited with 1');
    },
    () => ['web', 'future-app'],
  ]) {
    const result = classifyComparison({
      base: 'base-sha',
      head: 'head-sha',
      changedPaths: ['docs/README.md'],
      affected,
    });
    assert.equal(result.affectedFailed, true);
    assert.equal(result.affectedProjects, null);
    assert.ok(Object.values(result.classification).every(Boolean), result.affectedError);
  }
});

// The infra contracts moved out of the API (infra/contract-tests): the workflows and documents only they read select
// the infra lane, not the API lane.
test('files that only the infra contracts read select the infra lane, not the API lane', () => {
  for (const path of [
    '.github/workflows/web-tls-check.yml',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'docs/deploy/README.md',
    'apps/api/package.json',
  ]) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    assert.equal(ciLanes([path]).infra, true, path);
  }
  for (const path of ['.github/workflows/web-tls-check.yml', '.github/PULL_REQUEST_TEMPLATE.md'])
    assert.equal(ciLanes([path]).api, false, path);
  assert.equal(
    ciLanes(['infra/contract-tests/operations/platform/deployment-infra.spec.ts']).api,
    false,
  );
});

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

test('unknown paths outside every surface keep the conservative fail-open', () => {
  for (const path of ['future-surface/unknown.file', 'DESIGN.md', '.npmrc', '.nvmrc']) {
    assert.deepEqual(classifyChanges([path]), {
      web: true,
      api: true,
      backoffice: true,
      shared: true,
      e2e: true,
      storybook: true,
      infra: true,
      repoPolicy: true,
      agentWorkflow: true,
    });
  }
});

test('common agent workflow scripts select only the repo-policy lane', () => {
  for (const path of [
    'scripts/agents/common/workflow-entry.mjs',
    'scripts/agents/common/plan-store.mjs',
    'scripts/agents/common/adapter-contract.mjs',
  ]) {
    assert.deepEqual(classifyChanges([path]), {
      web: false,
      api: false,
      backoffice: false,
      shared: false,
      e2e: false,
      storybook: false,
      infra: false,
      repoPolicy: true,
      agentWorkflow: true,
    });
  }
});

test('agent surface changes select the agent workflow lane with the repo-policy lane', () => {
  for (const path of [
    'scripts/ci/agents/claude/claude-native-skills.test.mjs',
    'scripts/agents/claude/native-session.mjs',
    '.claude/skills/knu-review/SKILL.md',
    'docs/development/agent-workflows/qa.md',
  ]) {
    assert.deepEqual(classifyChanges([path]), {
      web: false,
      api: false,
      backoffice: false,
      shared: false,
      e2e: false,
      storybook: false,
      infra: false,
      repoPolicy: true,
      agentWorkflow: true,
    });
  }
});

test('token, new screen and Storybook check paths select the storybook lane', () => {
  for (const path of [
    'apps/web/src/styles/tokens/semantic.tokens.json',
    'apps/web/src/styles/tokens/tokens.generated.css',
    'apps/web/src/styles/fonts.ts',
    'apps/web/src/screens/landing/LandingScreen.tsx',
    'apps/web/e2e/storybook/stories.storybook.ts',
    'apps/web/postcss.config.mjs',
    'apps/web/react-compiler.config.ts',
  ]) {
    assert.deepEqual(
      ciLanes([path]),
      {
        web: true,
        api: false,
        backoffice: false,
        shared: false,
        e2e: true,
        storybook: true,
        // The generated token CSS is also a static page source (STATIC_PAGE_WEB_SOURCES).
        infra: STATIC_PAGE_WEB_SOURCES.includes(path),
        repoPolicy: false,
        agentWorkflow: false,
      },
      path,
    );
  }
  for (const path of [
    'apps/web/e2e/smoke.spec.ts',
    'apps/web/src/app/page.tsx',
    'apps/web/src/stylesheet.ts',
    'apps/web/src/screens.ts',
  ]) {
    assert.equal(classifyChanges([path]).storybook, false, path);
  }
  for (const path of [
    'apps/web/src/styles/tokens/README.md',
    'apps/web/src/screens/README.md',
    'apps/web/src/app/globals.css',
  ]) {
    assert.deepEqual(
      ciLanes([path]),
      {
        web: true,
        api: false,
        backoffice: false,
        shared: false,
        e2e: true,
        storybook: true,
        infra: false,
        repoPolicy: false,
        agentWorkflow: true,
      },
      path,
    );
  }
  // The Storybook check config is also a Playwright config the workflow contract test reads (below).
  assert.deepEqual(ciLanes(['apps/web/playwright.storybook.config.ts']), {
    web: true,
    api: false,
    backoffice: false,
    shared: false,
    e2e: true,
    storybook: true,
    infra: false,
    repoPolicy: true,
    agentWorkflow: true,
  });
});

// scripts/ci/contracts/workflow-command-boundary.test.mjs reads every Playwright config (the headless shell the browser
// jobs install, the e2e CI globalTimeout), so a change to one also runs the repo-policy lane that holds that test.
test('every tracked Playwright config selects the repo-policy lane that reads it', () => {
  const configs = [...tracked]
    .filter((path) => /(^|\/)playwright(\.[a-z]+)?\.config\.[cm]?[jt]s$/u.test(path))
    .sort();
  assert.ok(configs.includes('e2e/playwright.config.ts'), 'the Playwright configs are tracked');
  assert.deepEqual([...REPO_POLICY_PLAYWRIGHT_CONFIGS].sort(), configs);
  for (const path of configs) {
    const lanes = ciLanes([path]);
    assert.equal(lanes.repoPolicy, true, path);
    assert.equal(lanes.agentWorkflow, true, path);
  }
  assert.equal(ciLanes(['apps/web/e2e/smoke.spec.ts']).repoPolicy, false);
});

// scripts/infra/user-host/static-pages.test.mjs checks the ingress static pages against the Web sources they copy, so a
// change to one of those sources selects the infra lane that runs it. The list is what that test and its record read.
test('every Web source the static pages copy selects the infra lane that checks the copies', () => {
  const read = [
    readFileSync(`${repoRoot}scripts/infra/user-host/static-pages.test.mjs`, 'utf8'),
    readFileSync(`${repoRoot}scripts/infra/user-host/static-page-sources.json`, 'utf8'),
  ].join('\n');
  const sources = [...new Set(read.match(/apps\/web\/[\w./-]+\.[a-z]+/gu))].sort();
  assert.ok(
    sources.includes('apps/web/src/screens/ui/brand/art/logo-mark.png'),
    'the sources are read',
  );
  assert.deepEqual([...STATIC_PAGE_WEB_SOURCES].sort(), sources);
  for (const path of sources) {
    assert.ok(tracked.has(path), `${path} is tracked`);
    assert.equal(ciLanes([path]).infra, true, path);
  }
  assert.equal(ciLanes(['apps/web/src/screens/ui/brand/index.ts']).infra, false);
});

test('the storybook lane runs the static build and then the story visual check', () => {
  const webWorkflow = readFileSync(`${repoRoot}.github/workflows/web-ci.yml`, 'utf8');
  const steps = webWorkflow.split(/\n\s+- name:/u);
  const stepIndex = (command) => steps.findIndex((step) => step.includes(command));
  const build = stepIndex('pnpm --dir apps/web ci:storybook:build');
  const browserInstall = stepIndex('playwright install --with-deps --only-shell chromium');
  const visual = stepIndex('pnpm --dir apps/web ci:storybook:visual');

  assert.ok(build > 0 && browserInstall > build && visual > browserInstall);
  assert.match(steps[visual], /if: \$\{\{ inputs\.run_storybook \}\}/u);
});

// Web tests, stories and the Playwright fixture read their legal text from the API seed files through
// apps/web/src/legal/test-support/legal-seed-source.mjs, so a change to those files alone also runs the Web lane. This
// test reads the seed source's imports, so a change to the seed source also runs the repo-policy lane that holds it.
test('the legal seed files the Web test-only seed source imports select the Web lane with the API lane', () => {
  const sourcePath = 'apps/web/src/legal/test-support/legal-seed-source.mjs';
  const imported = [
    ...readFileSync(resolve(repoRoot, sourcePath), 'utf8').matchAll(/from '([^']+)'/gu),
  ]
    .map((match) => relative(repoRoot, resolve(repoRoot, dirname(sourcePath), match[1])))
    .filter((path) => path.startsWith('apps/api/'))
    .sort();
  assert.ok(imported.length > 0, 'the seed source imports the API seed files');
  assert.deepEqual([...(WEB_TEST_API_SEED_FILES ?? [])].sort(), imported);
  for (const path of imported) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    const lanes = ciLanes([path]);
    assert.equal(lanes.web, true, path);
    assert.equal(lanes.api, true, path);
    // The Legal stories render this text through the seed source, so the story check runs too.
    assert.equal(lanes.storybook, true, path);
  }
  assert.equal(ciLanes(['apps/api/prisma/seed-data/reference/seed-legal-documents.js']).web, false);
  assert.equal(ciLanes([sourcePath]).repoPolicy, true, 'the seed source runs this test');
  assert.equal(
    ciLanes(['apps/web/src/legal/test-support/legal-seed-documents.ts']).repoPolicy,
    false,
  );
});

test('the cross-app e2e workspace and every app path it imports select the e2e lane', () => {
  // The workspace's static check and browser run are the Cross-app e2e job of the e2e lane. It imports only the app paths
  // its tsconfig maps (e2e/README.md), so a change to one of them must run that job too: the e2e project depends on the
  // four apps (implicitDependencies). This test reads those mappings, so a change to the tsconfig also runs the
  // repo-policy lane that holds it (like the API test files above).
  const workspace = [...tracked].filter((path) => path.startsWith('e2e/'));
  assert.ok(workspace.includes('e2e/playwright.config.ts'), 'the e2e workspace is tracked');
  for (const path of workspace) {
    // The workflow contract test reads the Playwright config too (every Playwright config, below).
    const readHere = path === 'e2e/tsconfig.json' || REPO_POLICY_PLAYWRIGHT_CONFIGS.has(path);
    assert.deepEqual(
      ciLanes([path]),
      {
        web: false,
        api: false,
        backoffice: false,
        shared: false,
        e2e: true,
        storybook: false,
        infra: false,
        repoPolicy: readHere,
        agentWorkflow: readHere,
      },
      path,
    );
  }
  const { compilerOptions } = JSON.parse(
    readFileSync(resolve(repoRoot, 'e2e/tsconfig.json'), 'utf8'),
  );
  const imported = Object.values(compilerOptions.paths)
    .flat()
    .map((target) =>
      relative(repoRoot, resolve(repoRoot, 'e2e', target))
        .split(sep)
        .join('/'),
    )
    .flatMap((target) =>
      target.endsWith('/*')
        ? [...tracked].filter((path) => path.startsWith(target.slice(0, -1)))
        : [target],
    );
  assert.ok(
    imported.includes('apps/backoffice-web/e2e/support/totp.ts'),
    'the e2e workspace imports the backoffice e2e support',
  );
  for (const path of imported) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    assert.equal(ciLanes([path]).e2e, true, path);
  }
  // The backoffice e2e uses the same support, so the backoffice lane stays on.
  assert.equal(ciLanes(['apps/backoffice-web/e2e/support/totp.ts']).backoffice, true);
});

test('product files that agent tests read select the agent workflow lane, other product files do not', () => {
  assert.deepEqual(ciLanes(['apps/web/src/legal/test-support/legal-seed-documents.ts']), {
    web: true,
    api: false,
    backoffice: false,
    shared: false,
    e2e: true,
    storybook: true,
    infra: false,
    repoPolicy: false,
    agentWorkflow: true,
  });
  assert.equal(
    classifyChanges(['packages/shared/src/backoffice/legal/contract.ts']).agentWorkflow,
    true,
  );
  assert.equal(
    classifyChanges(['apps/web/src/main/tabs/home/sections/activity/dialogs/NewDialog.tsx'])
      .agentWorkflow,
    true,
  );
  assert.equal(classifyChanges(['apps/web/src/app/page.tsx']).agentWorkflow, false);
  assert.equal(classifyChanges(['apps/api/src/auth/auth.controller.ts']).agentWorkflow, false);
});

test('agent test product inputs are tracked and cover every product file the agent suite names or links', () => {
  for (const path of AGENT_TEST_PRODUCT_INPUTS.files) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    assert.match(path, /^(?:apps|packages)\//u);
  }
  for (const prefix of AGENT_TEST_PRODUCT_INPUTS.prefixes) {
    assert.ok(
      [...tracked].some((path) => path.startsWith(prefix)),
      `${prefix} has no tracked file`,
    );
  }
  const covered = (path) =>
    AGENT_TEST_PRODUCT_INPUTS.files.includes(path) ||
    AGENT_TEST_PRODUCT_INPUTS.prefixes.some((prefix) => path.startsWith(prefix));
  // Files under the agent test directory (tests of the agent suite, helpers and fixtures) that name a tracked product file,
  // and development documents that link one (the document graph test reads link targets). Directory names are routing
  // examples, not reads.
  const suite = discoverSuiteTests(repoRoot, 'agent-workflow');
  const sources = [...tracked].filter(
    (path) =>
      path.startsWith('scripts/ci/agents/') &&
      (!path.endsWith('.test.mjs') || suite.includes(path)),
  );
  const named = new Set();
  for (const source of sources) {
    for (const match of readFileSync(resolve(repoRoot, source), 'utf8').matchAll(
      /['`"]((?:apps|packages)\/[^'`"\s]+)['`"]/gu,
    ))
      if (tracked.has(match[1])) named.add(match[1]);
  }
  for (const document of [...tracked].filter(
    (path) => path.startsWith('docs/development/') && path.endsWith('.md'),
  )) {
    for (const match of readFileSync(resolve(repoRoot, document), 'utf8').matchAll(
      /\]\(([^)#\s]+)(?:#[^)]*)?\)/gu,
    )) {
      const target = relative(repoRoot, resolve(repoRoot, dirname(document), match[1]));
      if (/^(?:apps|packages)\//u.test(target) && tracked.has(target)) named.add(target);
    }
  }
  assert.ok(named.size > 0, 'the scan must find product files named by the agent suite');
  assert.deepEqual(
    [...named].filter((path) => !covered(path)),
    [],
  );
});

test('surface ownership document rows match the CI lanes for every representative path', async () => {
  const { surfaces, rows } = surfaceTable(await readFile(`${repoRoot}${surfaceDocPath}`, 'utf8'));
  assert.ok(surfaces.length > 0, 'surface definitions must name each surface in code spans');
  assert.ok(rows.length > 0, 'surface table must have rows');
  for (const status of STATUSES) {
    assert.ok(
      rows.some((row) => row.status === status),
      `surface table must keep a ${status} row`,
    );
  }
  for (const row of rows) {
    assert.ok(surfaces.includes(row.surface), `${row.family}: unknown surface ${row.surface}`);
    assert.ok(STATUSES.includes(row.status), `${row.family}: unknown status ${row.status}`);
    assert.equal(
      row.lanes === '전체',
      row.status === '의도한 fan-out',
      `${row.family}: only intended fan-out rows select every lane`,
    );
    assert.ok(codeSpans(row.owner).length > 0, `${row.family}: owner document is required`);
    for (const owner of codeSpans(row.owner)) {
      assert.ok(tracked.has(owner), `${row.family}: owner ${owner} is not tracked`);
    }
    assert.ok(row.examples.length > 0, `${row.family}: representative path is required`);
    for (const path of row.examples) {
      assert.ok(tracked.has(path), `${row.family}: ${path} is not tracked`);
      assert.deepEqual(ciLanes([path]), expectedLanes(row.lanes), `${row.family}: ${path}`);
      assert.equal(
        isIntendedFanOut(path),
        row.status !== '분류됨',
        `${row.family}: ${path} status must match isIntendedFanOut`,
      );
      // An Nx-decided fan-out path selects every surface lane, and Nx alone decides its product lanes.
      if (row.status === 'Nx 판정 fan-out')
        assert.deepEqual(
          NX_PRODUCT_LANES.filter((lane) => classifyChanges([path])[lane]),
          [],
          `${row.family}: Nx must decide the product lanes of ${path}`,
        );
    }
    // A tracked file the family cell names selects the row's lanes too. A row that says its agent test input files also
    // select agentWorkflow leaves that lane out of the comparison.
    const agentInputNote = row.family.includes('`agentWorkflow`도 켬');
    for (const path of codeSpans(row.family).filter((span) => tracked.has(span))) {
      const actual = ciLanes([path]);
      const expected = expectedLanes(row.lanes);
      if (agentInputNote) actual.agentWorkflow = expected.agentWorkflow;
      assert.deepEqual(actual, expected, `${row.family}: ${path} (named in the family cell)`);
    }
  }
  const fanOutFamilies = rows
    .filter((row) => row.status !== '분류됨')
    .flatMap((row) => codeSpans(row.family));
  const uncovered = [...tracked]
    .filter((path) => path && isIntendedFanOut(path))
    .filter(
      (path) =>
        !fanOutFamilies.some((family) =>
          family.endsWith('/**') ? path.startsWith(family.slice(0, -2)) : path === family,
        ),
    );
  assert.deepEqual(uncovered, [], 'every intended fan-out path needs a fan-out row');
});

// Nx leaves out the files .gitignore matches, so a tracked file inside a project root that an ignore rule matches selects
// no project lane. Each one stays listed with why no build, test or runtime reads it; a new one needs a lane rule or a
// place here.
const IGNORED_TRACKED_PROJECT_FILES = {
  // Next loads .env, .env.local and .env.<mode>[.local] only, and no repository script or test reads the template.
  'apps/web/.env.example': 'env template that no build, test or runtime loads',
};

test('tracked project files that an ignore rule matches are the listed inert ones', () => {
  const roots = Object.values(graph.nodes)
    .map((node) => node.data.root)
    .filter((root) => root && root !== '.');
  const ignoredTracked = execFileSync('git', ['ls-files', '-i', '-c', '--exclude-standard'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)
    .filter((path) => roots.some((root) => path.startsWith(`${root}/`)));
  assert.deepEqual(ignoredTracked, Object.keys(IGNORED_TRACKED_PROJECT_FILES));
});

test('every tracked path that selects every lane is an intended fan-out path', () => {
  const gaps = [...tracked]
    .filter(Boolean)
    .filter((path) => Object.values(classifyChanges([path])).every(Boolean))
    .filter((path) => !isIntendedFanOut(path));
  assert.deepEqual(gaps, []);
});

test('the shared setup action fans out to every lane and the cache-warm workflow selects the policy lanes', () => {
  const setupAction = '.github/actions/setup-workspace/action.yml';
  assert.ok(isIntendedFanOut(setupAction));
  assert.ok(Object.values(classifyChanges([setupAction])).every(Boolean));
  // The infra lane comes from the infra contract input prefix `.github/` (INFRA_CONTRACT_REPOSITORY_INPUTS), not from
  // this rule.
  assert.deepEqual(classifyChanges(['.github/workflows/cache-warm.yml']), {
    web: false,
    api: false,
    backoffice: false,
    shared: false,
    e2e: false,
    storybook: false,
    infra: true,
    repoPolicy: true,
    agentWorkflow: true,
  });
  assert.ok(!isIntendedFanOut('.github/workflows/cache-warm.yml'));
});

test('every path literal in the classifier rules matches a tracked path', async () => {
  const source = await readFile(new URL('./classify-changes.mjs', import.meta.url), 'utf8');
  const start = source.indexOf('const ROOT_TOOLCHAIN_PATHS');
  const end = source.indexOf('function runGit');
  assert.ok(start >= 0 && end > start, 'classifier rule region must stay before runGit');
  const literals = [...source.slice(start, end).matchAll(/'([^'\s]+)'/gu)]
    .map((match) => match[1])
    .filter((literal) => /[A-Za-z]/u.test(literal) && /[./]/u.test(literal) && literal !== '.md');
  assert.ok(literals.length > 0, 'classifier rules must name paths');
  const dead = [...new Set(literals)].filter((literal) =>
    literal.endsWith('/')
      ? ![...tracked].some((path) => path.startsWith(literal))
      : !tracked.has(literal),
  );
  assert.deepEqual(dead, []);
});

// Lane jobs run repository scripts: workflow `node scripts/...` steps, `pnpm` scripts (root and `--dir` packages,
// followed recursively), the lane package's own scripts and the web image build. Files of the lane package (tests,
// configs, harnesses) may also import a repository script or read one by its repository path. A change to such a
// script, or to any module an executed or imported script imports, must still select that lane.
const RELATIVE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/gu;

function repositoryPath(fromDirectory, target) {
  return relative(repoRoot, resolve(repoRoot, fromDirectory, target))
    .split(sep)
    .join('/');
}

function importClosure(entries) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path) || !tracked.has(path)) continue;
    seen.add(path);
    for (const match of readFileSync(`${repoRoot}${path}`, 'utf8').matchAll(RELATIVE_IMPORT))
      queue.push(repositoryPath(dirname(path), match[1]));
  }
  return seen;
}

function packageScripts(directory) {
  return JSON.parse(readFileSync(`${repoRoot}${directory}/package.json`, 'utf8')).scripts ?? {};
}

function repositoryScripts(command, directory = '.', depth = 0, found = new Set()) {
  for (const match of command.matchAll(/\bnode\s+((?:\.\.\/)*scripts\/\S+?\.mjs)\b/gu))
    found.add(repositoryPath(directory, match[1]));
  if (depth > 6) return found;
  for (const match of command.matchAll(
    /\bpnpm((?:\s+(?:--dir|-C)\s+\S+|\s+-s|\s+--silent|\s+run)*)\s+([a-z][\w:.-]*)/gu,
  )) {
    const target = (match[1].match(/(?:--dir|-C)\s+(\S+)/u) ?? [])[1];
    const scriptDirectory = target ? repositoryPath(directory, target) || '.' : directory;
    const script = packageScripts(scriptDirectory)[match[2]];
    if (script) repositoryScripts(script, scriptDirectory, depth + 1, found);
  }
  return found;
}

// Repository scripts that files of a lane package import (followed through their imports) or name by repository
// path (read as text, so only that file).
function packageScriptReferences(directory) {
  const imported = new Set();
  const named = new Set();
  for (const path of tracked) {
    if (!path.startsWith(`${directory}/`) || !/\.[cm]?[jt]sx?$/u.test(path)) continue;
    const source = readFileSync(`${repoRoot}${path}`, 'utf8');
    for (const match of source.matchAll(RELATIVE_IMPORT)) {
      const target = repositoryPath(dirname(path), match[1]);
      if (target.startsWith('scripts/')) imported.add(target);
    }
    for (const match of source.matchAll(/['"`](scripts\/[^'"`\s]+\.(?:mjs|js|sh))['"`]/gu))
      named.add(match[1]);
  }
  return { imported: [...imported], named: [...named] };
}

function laneEntries(sources, packageDirectory) {
  const found = new Set();
  for (const source of sources) repositoryScripts(source, '.', 0, found);
  if (!packageDirectory) return { run: [...found], named: [] };
  for (const script of Object.values(packageScripts(packageDirectory)))
    repositoryScripts(script, packageDirectory, 0, found);
  const references = packageScriptReferences(packageDirectory);
  return { run: [...found, ...references.imported], named: references.named };
}

test('scripts run or referenced by lane jobs and their imports select that lane', () => {
  const read = (path) => readFileSync(`${repoRoot}${path}`, 'utf8');
  const ciWorkflow = read('.github/workflows/ci.yml');
  const sharedJob = ciWorkflow.slice(
    ciWorkflow.indexOf('\n  shared:'),
    ciWorkflow.indexOf('\n  api:'),
  );
  assert.match(sharedJob, /pnpm shared:/u, 'the shared job must be found in ci.yml');
  const e2eJob = ciWorkflow.slice(
    ciWorkflow.indexOf('\n  e2e:'),
    ciWorkflow.indexOf('\n  repo_policy:'),
  );
  assert.match(e2eJob, /pnpm e2e:test/u, 'the Cross-app e2e job must be found in ci.yml');
  const webWorkflow = read('.github/workflows/web-ci.yml');
  const storybookSteps = webWorkflow
    .split(/\n\s+- name:/u)
    .filter((step) => step.includes('inputs.run_storybook') && /\brun:/u.test(step));
  assert.ok(storybookSteps.length > 0, 'the storybook step must be found in web-ci.yml');
  const infraChecks = [...tracked].filter(
    (path) =>
      /^scripts\/(?:infra|observability)\/.+\.mjs$/u.test(path) && !path.endsWith('.test.mjs'),
  );
  const infra = laneEntries([read('.github/workflows/infra-ci.yml')]);
  const lanes = {
    api: laneEntries([read('.github/workflows/api-ci.yml')], 'apps/api'),
    backoffice: (() => {
      const api = laneEntries([read('.github/workflows/backoffice-ci.yml')], 'apps/backoffice-api');
      const web = laneEntries([], 'apps/backoffice-web');
      return { run: [...api.run, ...web.run], named: [...api.named, ...web.named] };
    })(),
    web: laneEntries([webWorkflow, read('infra/deploy/web/Dockerfile')], 'apps/web'),
    storybook: laneEntries(storybookSteps),
    shared: laneEntries([sharedJob], 'packages/shared'),
    e2e: laneEntries([e2eJob], 'e2e'),
    infra: { run: [...infra.run, ...infraChecks], named: [] },
  };
  for (const lane of ['api', 'backoffice', 'web', 'storybook', 'infra', 'e2e'])
    assert.ok(lanes[lane].run.length > 0, `${lane} lane must run at least one repository script`);
  const missing = [];
  for (const [lane, { run, named }] of Object.entries(lanes))
    for (const path of new Set([...importClosure(run), ...named.filter((p) => tracked.has(p))]))
      if (!ciLanes([path])[lane]) missing.push(`${lane}: ${path}`);
  assert.deepEqual(missing, []);
});

// Directories that API tests name and join a file name to (only the joined files are read). Every other directory they
// name outside the API lane rules is listed (git ls-files, readdir) and must be a prefix of API_TEST_REPOSITORY_INPUTS.
const JOINED_API_TEST_ROOTS = new Map([
  ['docs/policies', 'pair-only-policy-boundary.spec.ts joins the policy documents it reads'],
]);
// The same for the infra contract project (infra/contract-tests), against INFRA_CONTRACT_REPOSITORY_INPUTS.
const JOINED_INFRA_CONTRACT_ROOTS = new Map();
// One-word literals of an API test that equal a repository directory name but are not paths: the source and the
// literal, with what it names. Each must still appear in its source.
const API_TEST_NON_PATH_LITERALS = new Map([
  [
    'apps/api/test/architecture/testing/api-test-runner-boundary.spec.ts',
    new Map([['e2e', 'the API e2e Vitest lane, not the cross-app e2e/ workspace']]),
  ],
]);
const PATH_LITERAL = /['"`]([^'"`\s$]+)['"`]/gu;
// A template literal that joins a name to a directory (`dir/${name}`) names that directory; the joined names are the
// literals of the same file (a joined root).
const TEMPLATE_DIRECTORY = /`([^`\s$]+)\/\$\{/gu;
const MARKDOWN_LINK = /\]\(([^)\s]+)\)/gu;

function resolvedImport(fromPath, specifier) {
  const target = repositoryPath(dirname(fromPath), specifier);
  return [target, `${target}.ts`, target.replace(/\.js$/u, '.ts'), `${target}/index.ts`].find(
    (path) => tracked.has(path),
  );
}

// The two test suites that read repository files outside their lane rules: API test files (API lane) and the infra
// contract project's test files (infra lane), each with its input list.
const READ_SUITES = {
  api: {
    lane: 'api',
    sources: () => [...tracked].filter(isApiTestFile),
    ownPath: (path) => path === 'apps/api' || path.startsWith('apps/api/'),
    inputs: API_TEST_REPOSITORY_INPUTS,
    joinedRoots: JOINED_API_TEST_ROOTS,
    nonPathLiterals: API_TEST_NON_PATH_LITERALS,
  },
  infra: {
    lane: 'infra',
    sources: () =>
      [...tracked].filter(
        (path) => path.startsWith('infra/contract-tests/') && /\.[cm]?[jt]sx?$/u.test(path),
      ),
    ownPath: (path) => path === 'infra' || path.startsWith('infra/'),
    inputs: INFRA_CONTRACT_REPOSITORY_INPUTS,
    joinedRoots: JOINED_INFRA_CONTRACT_ROOTS,
    nonPathLiterals: new Map(),
  },
};

// Repository files that a suite's tests read: tracked files they name by repository path (a `#fragment` and leading
// `../` segments dropped), files under the listed directories they name, file names joined to a named joined root
// (taken from the naming file and the files that import it), and the local link targets of the documents named by a
// test that parses markdown links (its source holds the `\]\(` of a link pattern): such a test checks that each target
// exists and carries the linked heading. Link targets are not followed further, and a directory target only has to exist.
function repositoryReads({
  lane,
  sources: sourceFiles,
  ownPath,
  inputs,
  joinedRoots,
  nonPathLiterals,
}) {
  const directories = new Set();
  for (const path of tracked)
    for (let index = path.indexOf('/'); index > 0; index = path.indexOf('/', index + 1))
      directories.add(path.slice(0, index));
  const sources = sourceFiles();
  const literals = new Map(
    sources.map((path) => {
      const source = readFileSync(`${repoRoot}${path}`, 'utf8');
      return [
        path,
        [...source.matchAll(PATH_LITERAL), ...source.matchAll(TEMPLATE_DIRECTORY)].map(
          (match) => match[1],
        ),
      ];
    }),
  );
  const importers = new Map();
  for (const path of sources)
    for (const match of readFileSync(`${repoRoot}${path}`, 'utf8').matchAll(RELATIVE_IMPORT)) {
      const target = resolvedImport(path, match[1]);
      if (target) importers.set(target, [...(importers.get(target) ?? []), path]);
    }
  const files = new Set();
  const named = new Map();
  const documents = new Map(sources.map((path) => [path, new Set()]));
  const read = (source, path) => {
    files.add(path);
    if (path.endsWith('.md')) documents.get(source).add(path);
  };
  for (const [source, values] of literals)
    for (const value of values) {
      if (nonPathLiterals.get(source)?.has(value)) continue;
      const path = value
        .replace(/#.*$/u, '')
        .replace(/^(?:\.\.?\/)+/u, '')
        .replace(/\/$/u, '');
      if (!path || ownPath(path) || (!path.includes('/') && !directories.has(path))) continue;
      if (tracked.has(path)) read(source, path);
      else if (directories.has(path)) named.set(path, [...(named.get(path) ?? []), source]);
    }
  const listed = (directory) =>
    inputs.prefixes.some((prefix) => `${directory}/`.startsWith(prefix));
  const laneOnly = (directory) =>
    [...tracked].every((path) => !path.startsWith(`${directory}/`) || ciLanes([path])[lane]);
  const problems = [];
  for (const [directory, namedBy] of named) {
    if (listed(directory) || laneOnly(directory)) continue;
    if (!joinedRoots.has(directory)) {
      problems.push(`${directory} (named by ${namedBy[0]}): add a listed prefix or a joined root`);
      continue;
    }
    for (const source of new Set(namedBy.flatMap((path) => [path, ...(importers.get(path) ?? [])])))
      for (const value of literals.get(source)) {
        const path = `${directory}/${value.replace(/^\.\//u, '').replace(/\/$/u, '')}`;
        if (tracked.has(path)) read(source, path);
        else if (directories.has(path) && !listed(path) && !laneOnly(path))
          problems.push(
            `${path} (joined by ${source}): a joined directory must be a listed prefix`,
          );
      }
  }
  for (const [source, named] of documents) {
    if (!readFileSync(`${repoRoot}${source}`, 'utf8').includes('\\]\\(')) continue;
    for (const document of named)
      for (const match of readFileSync(`${repoRoot}${document}`, 'utf8').matchAll(MARKDOWN_LINK)) {
        if (/^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(match[1])) continue;
        const target = repositoryPath(dirname(document), match[1].replace(/#.*$/u, ''));
        if (tracked.has(target) && !ownPath(target)) files.add(target);
      }
  }
  for (const directory of joinedRoots.keys())
    if (!named.has(directory) || listed(directory))
      problems.push(`${directory}: a joined root must be named by a test and not listed`);
  for (const [source, values] of nonPathLiterals)
    for (const value of values.keys())
      if (!literals.get(source)?.includes(value))
        problems.push(`${source}: the non-path literal ${value} no longer appears`);
  for (const prefix of inputs.prefixes)
    if (!named.has(prefix.replace(/\/$/u, ''))) problems.push(`${prefix}: no test names it`);
  return { files, problems, sources };
}

for (const [name, suite] of Object.entries(READ_SUITES))
  test(`repository files that ${name} tests read select the ${suite.lane} lane, and the input list has no stale entry`, () => {
    const { files, problems, sources } = repositoryReads(suite);
    assert.ok(files.size > 0, 'the scan must find repository files that the tests read');
    assert.deepEqual(
      sources.filter((path) => !classifyChanges([path]).repoPolicy),
      [],
      'a test file of the suite must select the repo-policy lane, which runs this check',
    );
    assert.deepEqual(problems, []);
    const listed = (path) => suite.inputs.prefixes.some((prefix) => path.startsWith(prefix));
    assert.deepEqual(
      [...files].filter((path) => !ciLanes([path])[suite.lane]).sort(),
      [],
      `add these files to the ${name} input list`,
    );
    assert.deepEqual(
      suite.inputs.files.filter((path) => !files.has(path) || listed(path)),
      [],
      'remove these entries: no test reads them, or a listed prefix covers them',
    );
    for (const prefix of suite.inputs.prefixes)
      for (const path of [...tracked].filter((candidate) => candidate.startsWith(prefix)))
        assert.equal(ciLanes([path])[suite.lane], true, path);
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

test('a path outside every lane rule keeps the full formatting check like every lane', () => {
  for (const path of ['future-surface/prettier-plugin.mjs', 'DESIGN.md', '.github/new-tool.yml']) {
    assert.ok(Object.values(classifyChanges([path])).every(Boolean), `${path} must be unknown`);
    assert.equal(formattingScope([path]), 'full', path);
    assert.equal(formattingScope(['docs/README.md', path]), 'full', `docs/README.md + ${path}`);
  }
  assert.equal(formattingScope(['packages/tsconfig/base.json']), 'changed');
});

test('an empty or oversized change list keeps the full formatting check', () => {
  const paths = (count) => Array.from({ length: count }, (_, index) => `docs/change-${index}.md`);
  assert.equal(formattingScope([]), 'full');
  assert.equal(formattingScope(paths(FORMATTING_CHANGED_PATH_LIMIT)), 'changed');
  assert.equal(formattingScope(paths(FORMATTING_CHANGED_PATH_LIMIT + 1)), 'full');
});

function temporaryRepository() {
  const root = mkdtempSync(join(tmpdir(), 'knu-classify-changes-'));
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

test('changed paths list deletions and both sides of a rename for classification and formatting', () => {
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
    const lanes = ciLanes(paths);
    assert.equal(lanes.web, true, 'the rename source keeps its lane');
    assert.equal(lanes.api, true, 'the deleted path keeps its lane');
    assert.equal(formattingScope(paths), 'changed');
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

function githubOutputs(path) {
  return Object.fromEntries(
    readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
}

test('the classify step outputs the formatting scope and the changed paths it covers', () => {
  const repository = temporaryRepository();
  try {
    repository.write('docs/a.md', '# A\n');
    repository.write('docs/b.md', '# B\n');
    const base = repository.commit('base');
    rmSync(join(repository.root, 'docs/b.md'));
    repository.write('docs/a.md', '# A\n\nEdited.\n');
    const head = repository.commit('docs');
    repository.write('.prettierrc', '{}\n');
    const configHead = repository.commit('config');

    const event = join(tmpdir(), `knu-classify-event-${process.pid}.json`);
    const output = join(tmpdir(), `knu-classify-output-${process.pid}`);
    const run = (before, after) => {
      writeFileSync(event, JSON.stringify({ before, after }));
      writeFileSync(output, '');
      classifyGithubEvent({
        eventName: 'push',
        eventPath: event,
        githubSha: after,
        githubOutput: output,
        cwd: repository.root,
      });
      return githubOutputs(output);
    };

    try {
      const changed = run(base, head);
      assert.equal(changed.formatting_scope, 'changed');
      assert.deepEqual(JSON.parse(changed.formatting_paths_json).toSorted(), [
        'docs/a.md',
        'docs/b.md',
      ]);

      const full = run(head, configHead);
      assert.equal(full.formatting_scope, 'full');
      assert.equal(full.formatting_paths_json, '[]');
    } finally {
      rmSync(event, { force: true });
      rmSync(output, { force: true });
    }
  } finally {
    rmSync(repository.root, { recursive: true, force: true });
  }
});

test('a fallback comparison against the head parent keeps the full formatting check', () => {
  const repository = temporaryRepository();
  const output = join(tmpdir(), `knu-classify-fallback-output-${process.pid}`);
  try {
    repository.write('docs/a.md', '# A\n');
    repository.commit('base');
    repository.write('docs/a.md', '# A\n\nEdited.\n');
    const head = repository.commit('docs');
    writeFileSync(output, '');
    const result = classifyGithubEvent({
      eventName: 'workflow_dispatch',
      githubSha: head,
      githubOutput: output,
      cwd: repository.root,
    });
    assert.equal(result.comparison.strategy, 'head-parent');
    assert.deepEqual(result.changedPaths, ['docs/a.md']);
    assert.equal(formattingScope(result.changedPaths), 'changed');
    const outputs = githubOutputs(output);
    assert.equal(outputs.formatting_scope, 'full');
    assert.equal(outputs.formatting_paths_json, '[]');
  } finally {
    rmSync(output, { force: true });
    rmSync(repository.root, { recursive: true, force: true });
  }
});

test('a classification failure keeps the full formatting check', () => {
  const root = mkdtempSync(join(tmpdir(), 'knu-classify-failure-'));
  try {
    const output = join(root, 'github-output');
    writeFileSync(join(root, 'event.json'), '{not json');
    const result = classifyGithubEvent({
      eventName: 'pull_request',
      eventPath: join(root, 'event.json'),
      githubOutput: output,
      cwd: root,
    });
    assert.equal(result.classificationFailed, true);
    const outputs = githubOutputs(output);
    assert.equal(outputs.classification_failed, 'true');
    assert.equal(outputs.formatting_scope, 'full');
    assert.equal(outputs.formatting_paths_json, '[]');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
