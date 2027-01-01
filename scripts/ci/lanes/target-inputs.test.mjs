import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, matchesGlob, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadProjectGraph } from './affected-projects.mjs';
import { NO_CHECK_PATHS, ROWS, rowsForTasks } from './ci-plan.mjs';
import {
  isImageSurface,
  listImageSurfaces,
} from '../../../infra/tooling/scripts/artifacts/image-inventory.mjs';
import { CI_TARGETS, ciTasks } from './ci-targets.mjs';
import { discoverSuiteTests, TREE_WIDE_AGENT_TESTS } from './repo-policy-test-files.mjs';
import { affectedTasks, tasksByFile, tasksForFiles } from './task-affected.mjs';
import { ciTaskCommands, testOwnership } from './test-ownership.mjs';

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
  const tasks = selected([
    'apps/web/src/app/page.tsx',
    'apps/api/src/user/auth/auth.controller.ts',
  ]);
  for (const [path, found] of tasks) assert.equal(found.has(AGENT_TASK), false, path);
});

// The rest of this file carries the classifier's path checks over to the CI target inputs: each list the classifier kept
// by hand is now a named input in nx.json, and each check asks Nx which CI tasks a tracked path selects. One Nx call per
// part of the tracked file list (task-affected.mjs) gives the selection of every tracked path.
let trackedSelection;
const tasksOf = (path) => {
  trackedSelection ??= tasksForFiles({ files: [...tracked], cwd: repoRoot });
  return trackedSelection.get(path) ?? new Set();
};
const selectsAny = (path, prefix) => [...tasksOf(path)].some((task) => task.startsWith(prefix));
const nxJson = JSON.parse(readFileSync(resolve(repoRoot, 'nx.json'), 'utf8'));

// The repository policy target runs the guards of the selection rules (the CI target table, the target inputs and the
// test ownership through each runner's configuration), so the files that hold those rules select it.
test('the project, workspace and test runner configuration files select the repository policy target', () => {
  const rules = [...tracked].filter((path) =>
    /(?:^|\/)(?:package\.json|project\.json|nx\.json|vitest\.config[^/]*\.[cm]?[jt]s|playwright[^/]*\.config\.[cm]?[jt]s)$/u.test(
      path,
    ),
  );
  assert.ok(rules.length > 30, `the scan must see the configuration files (${rules.length})`);
  assert.deepEqual(
    rules.filter((path) => !tasksOf(path).has('ci-tooling:ci:test')),
    [],
  );
});
const graph = loadProjectGraph({ cwd: repoRoot });

// Any code file of a project can import across projects, test files and tool scripts included, so a change to one can
// add a project dependency that the project graph boundary check rejects; production inputs alone miss test and tool
// files. A code file outside every project adds no project dependency, so it does not select the check (project settings
// and CI pipeline files still do): a new code path that no other target reads stays uncovered and keeps every row
// (fail-open).
test('every tracked code file of a project, and no other code file, selects the project graph boundary check', () => {
  const roots = Object.values(graph.nodes)
    .map((node) => node.data.root)
    .filter((root) => root && root !== '.');
  const inProject = (path) => roots.some((root) => path.startsWith(`${root}/`));
  const code = [...tracked].filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path));
  const projectCode = code.filter(inProject);
  const outside = code.filter((path) => !inProject(path));
  assert.ok(
    projectCode.length > 1000,
    `the scan must see the project code files (${projectCode.length})`,
  );
  assert.ok(
    outside.length > 10,
    `the scan must see code files outside every project (${outside.length})`,
  );
  assert.deepEqual(
    projectCode.filter((path) => !tasksOf(path).has('e2e:ci:graph-boundary')),
    [],
  );
  assert.deepEqual(
    outside.filter((path) => tasksOf(path).has('e2e:ci:graph-boundary')),
    [],
  );
});

// Project settings (the named input `projectGraph`: `nx.json` and every `package.json` and `project.json`) shape the
// project graph, so a change to one also selects the graph checks of the e2e workspace, the infra script checks that read
// the graph and the repository policy target. The surface document's path family lines name the rows of their
// representative paths and state this rule for the settings files of every family.
test('every tracked project settings file selects the graph checks, the infra script checks and the repository policy target', () => {
  const settings = [...tracked].filter(
    (path) => path === 'nx.json' || /(?:^|\/)(?:package|project)\.json$/u.test(path),
  );
  assert.ok(
    settings.length > 20,
    `the scan must see the project settings files (${settings.length})`,
  );
  const required = [
    'e2e:ci:graph-boundary',
    'infra-tooling:ci:test',
    'infra-tooling:ci:check:static',
    'ci-tooling:ci:test',
  ];
  assert.deepEqual(
    settings.flatMap((path) =>
      required.filter((task) => !tasksOf(path).has(task)).map((task) => `${path} -> ${task}`),
    ),
    [],
  );
});

// An app image target (`<app>:ci:image`, the Dockerfile workspace package check) reads its own docker/ files and the
// production files of its image workspace closure (the projects the app depends on), not every project setting: a
// settings file inside the closure selects it, one outside does not.
test('an app image target is selected by the settings of its image workspace closure and by no other project setting', () => {
  for (const app of ['api', 'web', 'backoffice-api', 'backoffice-web']) {
    const closure = new Set([app]);
    const queue = [app];
    while (queue.length > 0)
      for (const edge of graph.dependencies[queue.pop()] ?? [])
        if (!closure.has(edge.target)) {
          closure.add(edge.target);
          queue.push(edge.target);
        }
    const task = `${app}:ci:image`;
    const settings = (project) =>
      [...tracked].filter((path) =>
        new RegExp(`^${graph.nodes[project].data.root}/(?:package|project)\\.json$`, 'u').test(
          path,
        ),
      );
    const inside = [...closure].flatMap(settings);
    const outside = Object.keys(graph.nodes)
      .filter((project) => !closure.has(project) && graph.nodes[project].data.root !== '.')
      .flatMap(settings);
    assert.ok(inside.length > 1 && outside.length > 0, task);
    assert.deepEqual(
      inside.filter((path) => !tasksOf(path).has(task)),
      [],
      `${task}: settings inside the closure`,
    );
    assert.deepEqual(
      outside.filter((path) => tasksOf(path).has(task)),
      [],
      `${task}: settings outside the closure`,
    );
    assert.ok(tasksOf(`apps/${app}/docker/Dockerfile`).has(task), `${task}: its Dockerfile`);
  }
});

// The e2e targets read the production files of the projects the e2e workspace depends on, the project settings and the
// code files of every project (the graph check). A file of any other project that is neither code nor a project setting
// (a document, a fixture) therefore selects no e2e target unless the CI pipeline reads it (every row); the surface
// document states this rule for the tool project families.
test('a non-code file of a project the e2e workspace does not depend on selects no e2e target', () => {
  const closure = new Set(['e2e']);
  const queue = ['e2e'];
  while (queue.length > 0)
    for (const edge of graph.dependencies[queue.pop()] ?? [])
      if (graph.nodes[edge.target] && !closure.has(edge.target)) {
        closure.add(edge.target);
        queue.push(edge.target);
      }
  const roots = Object.entries(graph.nodes)
    .filter(([name, node]) => !closure.has(name) && node.data.root && node.data.root !== '.')
    .map(([, node]) => node.data.root);
  const files = [...tracked]
    .filter((path) => roots.some((root) => path.startsWith(`${root}/`)))
    .filter(
      (path) =>
        !/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path) &&
        !/(?:^|\/)(?:package|project)\.json$/u.test(path),
    );
  assert.ok(
    files.length > 20,
    `the scan must see the non-code tool project files (${files.length})`,
  );
  const everyRow = (path) => rowsForTasks([...tasksOf(path)]).length === ROWS.length;
  assert.deepEqual(
    files.filter(
      (path) => !everyRow(path) && [...tasksOf(path)].some((task) => task.startsWith('e2e:')),
    ),
    [],
  );
});

// The workspace paths a named input lists: literal files, and the directory of each `<directory>/**/*` entry.
function namedInputPaths(name) {
  const files = [];
  const prefixes = [];
  for (const entry of nxJson.namedInputs[name]) {
    assert.equal(typeof entry, 'string', `${name}: ${JSON.stringify(entry)}`);
    if (!entry.startsWith('{workspaceRoot}/')) continue;
    const path = entry.slice('{workspaceRoot}/'.length);
    if (path.endsWith('/**/*')) prefixes.push(path.slice(0, -'**/*'.length));
    else if (!/[*{}!]/u.test(path)) files.push(path);
  }
  return { files, prefixes };
}

// The infra components with contract specs share the infraContractReads input.
const INFRA_CONTRACT_TASKS = ['user-host', 'observability', 'database', 'release'].map(
  (component) => `infra-${component}:ci:test`,
);

test('files that only the infra contracts read select the infra contract targets, not the API targets', () => {
  for (const path of [
    '.github/workflows/web-tls-check.yml',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'docs/README.md',
    'apps/api/package.json',
  ]) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    for (const task of INFRA_CONTRACT_TASKS) assert.ok(tasksOf(path).has(task), `${path}: ${task}`);
  }
  for (const path of [
    '.github/workflows/web-tls-check.yml',
    '.github/PULL_REQUEST_TEMPLATE.md',
    'infra/user-host/test/deployment-infra.spec.ts',
  ])
    assert.equal(selectsAny(path, 'api:'), false, path);
});

// The image inventory check (the supply chain test of the infra tooling tests and the production candidate validation of
// the static infra checks) reads every tracked file in the shape of a Renovate image manager file, anywhere in the
// repository, so a change to any of them must select both tasks (#1164: an eval runner Dockerfile and Compose file under
// scripts/ops selected neither).
const IMAGE_INVENTORY_TASKS = ['infra-tooling:ci:test', 'infra-tooling:ci:check:static'];

test('every tracked image surface selects the infra tasks that check the image inventory', () => {
  const surfaces = listImageSurfaces(repoRoot);
  assert.ok(surfaces.includes('apps/api/docker/Dockerfile'), 'image surfaces are listed');
  const missing = surfaces.flatMap((path) =>
    IMAGE_INVENTORY_TASKS.filter((task) => !tasksOf(path).has(task)).map(
      (task) => `${path}: ${task}`,
    ),
  );
  assert.deepEqual(missing, []);
});

// Tracked files cover only the shapes the repository uses today, so one path of each Renovate image manager shape the
// inventory check reads must select both tasks too. The paths sit in project roots, where no input fails open, and avoid
// ignored directory names such as build/.
test('every image surface shape selects the infra tasks that check the image inventory', () => {
  const shapes = [
    'apps/web/tools/Dockerfile',
    'apps/web/tools/api.Dockerfile',
    'apps/web/tools/Containerfile',
    'apps/web/tools/compose.yaml',
    'apps/web/tools/docker-compose.local.yml',
    'apps/web/tools/action.yml',
    'apps/web/workflow-templates/check.yml',
    'apps/web/.github/workflows/check.yml',
    'apps/web/.gitea/actions/check/action.yaml',
    'packages/shared/.forgejo/workflows/check.yaml',
    'apps/web/.devcontainer/Dockerfile',
  ];
  for (const path of shapes) assert.ok(isImageSurface(path), `${path} is an image surface`);
  const selection = tasksForFiles({ files: shapes, cwd: repoRoot });
  const missing = shapes.flatMap((path) =>
    IMAGE_INVENTORY_TASKS.filter((task) => !(selection.get(path) ?? new Set()).has(task)).map(
      (task) => `${path}: ${task}`,
    ),
  );
  assert.deepEqual(missing, []);
});

const WEB_STORYBOOK_TASKS = ['web:ci:storybook:build', 'web:ci:storybook:visual:shard'];
// The API auth mail keeps a copy of the light token values and its unit test compares the copy with this file
// (apps/api/test/architecture/domains/user/auth-mail-theme-tokens.spec.ts), so of the Storybook paths only this one
// selects the API tests.
const API_MAIL_TOKEN_SOURCE = 'apps/web/src/styles/tokens/tokens.generated.css';

test('token, screen and Storybook check paths select the Web Storybook targets', () => {
  for (const path of [
    'apps/web/src/styles/tokens/semantic.tokens.json',
    'apps/web/src/styles/tokens/tokens.generated.css',
    'apps/web/src/styles/fonts.ts',
    'apps/web/src/screens/landing/LandingScreen.tsx',
    'apps/web/e2e/storybook/stories.storybook.ts',
    'apps/web/postcss.config.mjs',
    'apps/web/react-compiler.config.ts',
    'apps/web/src/styles/tokens/README.md',
    'apps/web/src/screens/README.md',
    'apps/web/src/app/globals.css',
    'apps/web/playwright.storybook.config.ts',
  ]) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    for (const task of WEB_STORYBOOK_TASKS) assert.ok(tasksOf(path).has(task), `${path}: ${task}`);
    for (const prefix of ['api:', 'backoffice-api:', 'backoffice-web:'])
      assert.equal(
        selectsAny(path, prefix),
        path === API_MAIL_TOKEN_SOURCE && prefix === 'api:',
        `${path}: ${prefix}`,
      );
  }
  assert.ok(tasksOf(API_MAIL_TOKEN_SOURCE).has('api:ci:test:unit'), API_MAIL_TOKEN_SOURCE);
  for (const path of ['apps/web/e2e/smoke.spec.ts', 'apps/web/src/app/page.tsx'])
    for (const task of WEB_STORYBOOK_TASKS) assert.equal(tasksOf(path).has(task), false, path);
  // Paths that only share a prefix with a Storybook source directory stay out of the Storybook inputs.
  for (const path of ['apps/web/src/stylesheet.ts', 'apps/web/src/screens.ts'])
    assert.equal(
      nxJson.namedInputs.webStorybookSources.some(
        (entry) =>
          entry.startsWith('{projectRoot}/') &&
          matchesGlob(path, `apps/web/${entry.slice('{projectRoot}/'.length)}`),
      ),
      false,
      path,
    );
});

// scripts/ci/contracts/workflow-command-boundary.test.mjs reads every Playwright config (the headless shell the browser
// jobs install, the e2e CI globalTimeout), so a change to one also runs the repository policy target that holds it.
test('every tracked Playwright config selects the repository policy target that reads it', () => {
  const configs = [...tracked]
    .filter((path) => /(^|\/)playwright(\.[a-z]+)?\.config\.[cm]?[jt]s$/u.test(path))
    .sort();
  assert.ok(configs.includes('e2e/playwright.config.ts'), 'the Playwright configs are tracked');
  assert.deepEqual(
    namedInputPaths('productTestReads')
      .files.filter((path) => /playwright/u.test(path))
      .sort(),
    configs,
  );
  for (const path of configs) assert.ok(tasksOf(path).has(REPO_POLICY_TASK), path);
  assert.equal(tasksOf('apps/web/e2e/smoke.spec.ts').has(REPO_POLICY_TASK), false);
});

// infra/user-host/scripts/static-pages.test.mjs checks the ingress static pages against the Web sources they copy, so a
// change to one of those sources selects the infra script target that runs it. The list is what that test and its record
// read, and the literal Web source entries of the ingress input are exactly that list.
test('every Web source the static pages copy selects the user host target that checks the copies', () => {
  const read = [
    readFileSync(resolve(repoRoot, 'infra/user-host/scripts/static-pages.test.mjs'), 'utf8'),
    readFileSync(resolve(repoRoot, 'infra/user-host/scripts/static-page-sources.json'), 'utf8'),
  ].join('\n');
  const sources = [...new Set(read.match(/apps\/web\/[\w./-]+\.[a-z]+/gu))].sort();
  assert.ok(
    sources.includes('apps/web/src/screens/ui/brand/art/logo-mark.png'),
    'sources are read',
  );
  assert.deepEqual(namedInputPaths('webIngressSources').files.sort(), sources);
  for (const path of sources) {
    assert.ok(tracked.has(path), `${path} is tracked`);
    assert.ok(tasksOf(path).has('infra-user-host:ci:test'), path);
  }
  assert.equal(
    tasksOf('apps/web/src/screens/ui/brand/index.ts').has('infra-user-host:ci:test'),
    false,
  );
});

// Web tests, stories and the Playwright fixture read their legal text from the API seed files through
// apps/web/src/legal/test-support/legal-seed-source.mjs, so a change to those files alone also runs the Web unit test and
// Storybook targets. This test reads the seed source's imports, so a change to the seed source also runs the repository
// policy target that holds it.
test('the legal seed files the Web test-only seed source imports select the Web targets with the API targets', () => {
  const sourcePath = 'apps/web/src/legal/test-support/legal-seed-source.mjs';
  const imported = [
    ...readFileSync(resolve(repoRoot, sourcePath), 'utf8').matchAll(/from '([^']+)'/gu),
  ]
    .map((match) => repoPath(resolve(repoRoot, dirname(sourcePath), match[1])))
    .filter((path) => path.startsWith('apps/api/'))
    .sort();
  assert.ok(imported.length > 0, 'the seed source imports the API seed files');
  assert.deepEqual(namedInputPaths('webTestSeeds').files.sort(), imported);
  for (const path of imported) {
    assert.ok(tracked.has(path), `${path} is not tracked`);
    for (const task of ['web:ci:test', 'api:ci:test:unit', ...WEB_STORYBOOK_TASKS])
      assert.ok(tasksOf(path).has(task), `${path}: ${task}`);
  }
  const unread = 'apps/api/prisma/seed-data/reference/seed-legal-documents.js';
  for (const task of ['web:ci:test', ...WEB_STORYBOOK_TASKS])
    assert.equal(tasksOf(unread).has(task), false, `${unread}: ${task}`);
  assert.ok(tasksOf(sourcePath).has(REPO_POLICY_TASK), 'the seed source runs this test');
  assert.equal(
    tasksOf('apps/web/src/legal/test-support/legal-seed-documents.ts').has(REPO_POLICY_TASK),
    false,
  );
});

// The mail preview stories and their Web unit test read the auth mails as the API renders them through
// apps/web/src/auth/test-support/auth-mail-fixtures.ts, so a fixture change alone (a render change, or a mail the API
// starts rendering) also runs the Web unit test and Storybook targets, and the renderer alone does not. The reader
// imports the fixtures as typed modules and checks their shape, so the Web typecheck and typed lint read them too and
// run on a fixture change alone. This test reads the reader's imports, so a change to the reader also runs the
// repository policy target that holds it.
const WEB_MAIL_FIXTURE_TASKS = [
  'web:ci:test',
  'web:ci:typecheck',
  'web:ci:lint',
  ...WEB_STORYBOOK_TASKS,
];

test('the rendered auth mail fixtures the Web test-only reader imports select the Web targets with the API targets', () => {
  const readerPath = 'apps/web/src/auth/test-support/auth-mail-fixtures.ts';
  const fixtureDirectory = 'apps/api/src/user/auth/mail/__fixtures__/';
  const imported = [
    ...readFileSync(resolve(repoRoot, readerPath), 'utf8').matchAll(/from '([^']+)'/gu),
  ]
    .map((match) => repoPath(resolve(repoRoot, dirname(readerPath), match[1])))
    .filter((path) => path.startsWith('apps/api/'))
    .sort();
  assert.ok(imported.length > 0, 'the reader imports the API fixtures');
  assert.deepEqual(namedInputPaths('webAuthMailFixtures'), {
    files: [],
    prefixes: [fixtureDirectory],
  });
  for (const path of imported) {
    assert.ok(path.startsWith(fixtureDirectory), `${path} is outside ${fixtureDirectory}`);
    assert.ok(tracked.has(path), `${path} is not tracked`);
    for (const task of ['api:ci:test:unit', ...WEB_MAIL_FIXTURE_TASKS])
      assert.ok(tasksOf(path).has(task), `${path}: ${task}`);
  }
  const renderer = 'apps/api/src/user/auth/mail/auth-mail-render.ts';
  assert.ok(tracked.has(renderer), `${renderer} is not tracked`);
  for (const task of WEB_MAIL_FIXTURE_TASKS)
    assert.equal(tasksOf(renderer).has(task), false, `${renderer}: ${task}`);
  for (const task of ['web:ci:test', REPO_POLICY_TASK, ...WEB_STORYBOOK_TASKS])
    assert.ok(tasksOf(readerPath).has(task), `${readerPath}: ${task}`);
});

test('the cross-app e2e workspace and every app path it imports select the e2e targets', () => {
  // The workspace's static check and browser run are the two e2e rows. It imports only the app paths its tsconfig maps
  // (e2e/README.md), so a change to one of them runs those rows too. This test reads those mappings, so a change to the
  // tsconfig also runs the repository policy target that holds it (like the Playwright configs above), as does its
  // package.json, which holds the e2e target inputs.
  const workspace = [...tracked].filter((path) => path.startsWith('e2e/'));
  assert.ok(workspace.includes('e2e/playwright.config.ts'), 'the e2e workspace is tracked');
  for (const path of workspace) {
    for (const task of ['e2e:ci:lint', 'e2e:ci:test', 'e2e:ci:typecheck'])
      assert.ok(tasksOf(path).has(task), `${path}: ${task}`);
    for (const prefix of ['web:', 'api:', 'backoffice-api:', 'backoffice-web:', '@repo/'])
      assert.equal(selectsAny(path, prefix), false, `${path}: ${prefix}`);
    const readHere = ['e2e/tsconfig.json', 'e2e/playwright.config.ts', 'e2e/package.json'].includes(
      path,
    );
    assert.equal(tasksOf(path).has(REPO_POLICY_TASK), readHere, `${path}: ${REPO_POLICY_TASK}`);
  }
  const { compilerOptions } = JSON.parse(
    readFileSync(resolve(repoRoot, 'e2e/tsconfig.json'), 'utf8'),
  );
  const imported = Object.values(compilerOptions.paths)
    .flat()
    .map((target) => repoPath(resolve(repoRoot, 'e2e', target)))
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
    assert.ok(tasksOf(path).has('e2e:ci:test'), path);
  }
  // The backoffice e2e uses the same support, so the backoffice Web targets run too.
  assert.ok(tasksOf('apps/backoffice-web/e2e/support/totp.ts').has('backoffice-web:ci:e2e'));
});

// Every tracked file selects a CI task, except the listed no-check files and the `.plans/` placeholders: no CI target
// reads `.plans/` (S6PR-Q5), so a change there keeps every row (fail-open), and a no-check file selects no row.
test('every tracked file selects a CI task, except the no-check files and the plan placeholders', () => {
  const none = [...tracked].filter((path) => tasksOf(path).size === 0).sort();
  assert.deepEqual(
    none.filter((path) => !path.startsWith('.plans/')),
    Object.keys(NO_CHECK_PATHS).sort(),
  );
  assert.ok(
    none.filter((path) => path.startsWith('.plans/')).every((path) => path.endsWith('README.md')),
  );
});

// A tracked path that selects every row changes how every CI job runs or what every project reads. Each one is an input
// of the CI pipeline (the workflow, the setup action, the toolchain pins and the plan and row scripts), a shared lint or
// TypeScript configuration package, the Nx workspace file, `.gitignore` (Nx reads it for every project's files) or the
// lockfile; and each CI pipeline input selects every row.
const EVERY_ROW_INPUTS = ['ciPipeline', 'lintConfig', 'typescriptConfig'];
const EVERY_ROW_FILES = ['.gitignore', 'nx.json', 'pnpm-lock.yaml'];

test('every tracked path that selects every row is a pipeline or shared configuration input', () => {
  const patterns = (name) =>
    nxJson.namedInputs[name].map((entry) => entry.slice('{workspaceRoot}/'.length));
  const isInput = (path, names) =>
    EVERY_ROW_FILES.includes(path) ||
    names.some((name) => patterns(name).some((pattern) => matchesGlob(path, pattern)));
  const everyRow = [...tracked].filter(
    (path) => rowsForTasks([...tasksOf(path)]).length === ROWS.length,
  );
  assert.deepEqual(
    everyRow.filter((path) => !isInput(path, EVERY_ROW_INPUTS)),
    [],
  );
  const pipeline = [...tracked].filter((path) =>
    patterns('ciPipeline').some((pattern) => matchesGlob(path, pattern)),
  );
  assert.ok(pipeline.includes('.github/actions/setup-workspace/action.yml'));
  assert.ok(pipeline.includes('scripts/ci/lanes/run-ci-row.mjs'));
  assert.deepEqual(
    pipeline.filter((path) => !everyRow.includes(path)),
    [],
  );
});

// Every workspace path a CI target input names still names a tracked file: a literal is a tracked file and a glob
// matches one. Named inputs are followed; a `{projectRoot}` entry is read against each project that uses it. A few globs
// name files that do not exist yet, so that adding one selects the target that must check it.
const INPUTS_FOR_NEW_FILES = {
  '{workspaceRoot}/**/prettier.config.*':
    'a Prettier configuration module changes how every file is formatted',
  '{workspaceRoot}/**/.gitattributes':
    'Git applies checkout attributes such as line endings to every file',
  '{workspaceRoot}/apps/web/public/**/*':
    'the ingress check serves the files added to the Web public directory',
  '{workspaceRoot}/**/action.{yml,yaml}':
    'the image inventory check reads an action file anywhere; the tracked ones sit under .github, which infraLaneReads holds',
};

test('every workspace path in the CI target inputs matches a tracked path', () => {
  const trackedList = [...tracked];
  const dead = new Set();
  const visit = (entry, root, seen) => {
    if (typeof entry !== 'string' || entry.startsWith('^')) return;
    if (Object.hasOwn(nxJson.namedInputs, entry)) {
      if (seen.has(entry)) return;
      seen.add(entry);
      for (const inner of nxJson.namedInputs[entry]) visit(inner, root, seen);
      return;
    }
    // An exclusion of a shared named input need not apply to every project that uses it.
    if (entry.startsWith('!')) return;
    const pattern = entry.replace('{workspaceRoot}/', '').replace('{projectRoot}', root);
    if (pattern.includes('{workspaceRoot}') || pattern.includes('{projectRoot}')) return;
    const found = /[*{}]/u.test(pattern)
      ? trackedList.some((path) => matchesGlob(path, pattern))
      : tracked.has(pattern);
    if (!found && !Object.hasOwn(INPUTS_FOR_NEW_FILES, entry))
      dead.add(entry.includes('{projectRoot}') ? `${entry} (${root})` : entry);
  };
  for (const task of ciTasks()) {
    const [project, ...name] = task.split(':');
    const node = graph.nodes[project];
    for (const entry of node.data.targets[name.join(':')].inputs ?? [])
      visit(entry, node.data.root, new Set());
  }
  assert.deepEqual([...dead].sort(), []);
});

// CI tasks run repository scripts: `node scripts/...` in their command and in the package scripts it runs (`pnpm`,
// `pnpm --dir`, followed recursively). Files of a project (tests, configs, harnesses) may also import a repository script
// or read one by its repository path. A change to such a script, or to any module it imports, must select the task that
// runs it (a project file's reference: a task of that project).
const RELATIVE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)['"](\.{1,2}\/[^'"]+)['"]/gu;

function importClosure(entries) {
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const path = queue.shift();
    if (seen.has(path) || !tracked.has(path)) continue;
    seen.add(path);
    for (const match of readFileSync(resolve(repoRoot, path), 'utf8').matchAll(RELATIVE_IMPORT))
      queue.push(repoPath(resolve(repoRoot, dirname(path), match[1])));
  }
  return seen;
}

function packageScripts(directory) {
  return (
    JSON.parse(readFileSync(resolve(repoRoot, directory, 'package.json'), 'utf8')).scripts ?? {}
  );
}

function repositoryScripts(command, directory = '.', depth = 0, found = new Set()) {
  // Repository scripts live under scripts/, an infra component's scripts/ and an app's scripts/.
  for (const match of command.matchAll(
    /\bnode\s+((?:\.\.\/)*(?:(?:apps|infra)\/[\w-]+\/)?scripts\/\S+?\.mjs)\b/gu,
  ))
    found.add(repoPath(resolve(repoRoot, directory, match[1])));
  if (depth > 6) return found;
  for (const match of command.matchAll(
    /\bpnpm((?:\s+(?:--dir|-C)\s+\S+|\s+-s|\s+--silent|\s+run)*)\s+([a-z][\w:.-]*)/gu,
  )) {
    const target = (match[1].match(/(?:--dir|-C)\s+(\S+)/u) ?? [])[1];
    const scriptDirectory = target
      ? repoPath(resolve(repoRoot, directory, target)) || '.'
      : directory;
    const script = packageScripts(scriptDirectory)[match[2]];
    if (script) repositoryScripts(script, scriptDirectory, depth + 1, found);
  }
  return found;
}

// Repository scripts that files of a project import (followed through their imports) or name by repository path (read
// as text, so only that file).
const REPOSITORY_SCRIPT = /^(?:infra\/[\w-]+\/)?scripts\//u;
function projectScriptReferences(root) {
  // A project's own files: under its root and not under a project nested in it (the infra package holds the components).
  const nested = Object.values(graph.nodes)
    .map((node) => node.data.root)
    .filter((other) => other !== root && other.startsWith(`${root}/`));
  const imported = new Set();
  const named = new Set();
  for (const path of tracked) {
    if (!path.startsWith(`${root}/`) || !/\.[cm]?[jt]sx?$/u.test(path)) continue;
    if (nested.some((other) => path.startsWith(`${other}/`))) continue;
    const source = readFileSync(resolve(repoRoot, path), 'utf8');
    for (const match of source.matchAll(RELATIVE_IMPORT)) {
      const target = repoPath(resolve(repoRoot, dirname(path), match[1]));
      if (REPOSITORY_SCRIPT.test(target)) imported.add(target);
    }
    for (const match of source.matchAll(
      /['"`]((?:infra\/[\w-]+\/)?scripts\/[^'"`\s]+\.(?:mjs|js|sh))['"`]/gu,
    ))
      if (tracked.has(match[1])) named.add(match[1]);
  }
  return [...importClosure(imported), ...named];
}

test('scripts that CI tasks run or that project files reference select those tasks', () => {
  const missing = [];
  const commands = ciTaskCommands(repoRoot, graph, CI_TARGETS);
  let scripts = 0;
  for (const { id, cwd, command } of commands)
    for (const path of importClosure(repositoryScripts(command, cwd))) {
      scripts += 1;
      if (!tasksOf(path).has(id)) missing.push(`${id}: ${path}`);
    }
  assert.ok(scripts > 20, `the scan must find the scripts CI tasks run (${scripts})`);
  for (const project of Object.keys(CI_TARGETS)) {
    const root = graph.nodes[project].data.root;
    if (root.startsWith('scripts/')) continue;
    for (const path of projectScriptReferences(root))
      if (!selectsAny(path, `${project}:`)) missing.push(`${project}: ${path}`);
  }
  // The Web image runs the standalone preparation that the Web browser target also runs before its smoke check.
  const dockerfile = readFileSync(resolve(repoRoot, 'apps/web/docker/Dockerfile'), 'utf8');
  for (const path of importClosure(repositoryScripts(dockerfile)))
    if (!selectsAny(path, 'web:')) missing.push(`web image: ${path}`);
  // Every infra component script selects a task of its own component project.
  for (const path of [...tracked].filter(
    (candidate) =>
      /^infra\/[^/]+\/scripts\/.+\.mjs$/u.test(candidate) && !candidate.endsWith('.test.mjs'),
  ))
    if (!selectsAny(path, `infra-${path.split('/')[1]}:`)) missing.push(`infra: ${path}`);
  assert.deepEqual(missing, []);
});

// Directories that API tests name and join a file name to (only the joined files are read). Every other directory they
// name outside the API project is listed (git ls-files, readdir) and must be a directory of the apiTestReads input.
const JOINED_API_TEST_ROOTS = new Map([
  ['docs/policies', 'pair-only-policy-boundary.spec.ts joins the policy documents it reads'],
  [
    'apps/api/docker',
    'lightsail-secret-delivery.spec.ts joins the image files it reads (Dockerfile, entrypoint, secret-mount contract)',
  ],
]);
// The same for the infra contract specs (infra/<component>/test/), against the infraContractReads input.
const JOINED_INFRA_CONTRACT_ROOTS = new Map();
// Directories an API test builds from path segments (`join(root, 'packages', 'database')`), so the scan sees only the
// first segment: the named segment, the directory the test reads, and why. Every tracked file of that directory must
// select the API test target, which follows the database package through its production inputs.
const API_TEST_SEGMENT_DIRECTORIES = new Map([
  [
    'packages',
    {
      directory: 'packages/database',
      reason: 'api-sql-boundary.spec.ts reads the TypedSQL files and their generated index',
    },
  ],
]);
// One-word literals of an API test that equal a repository directory name but are not paths: the source and the
// literal, with what it names. Each must still appear in its source.
const API_TEST_NON_PATH_LITERALS = new Map([
  [
    'apps/api/test/architecture/testing/api-test-runner-boundary.spec.ts',
    new Map([['e2e', 'the API e2e Vitest target, not the cross-app e2e/ workspace']]),
  ],
]);
const PATH_LITERAL = /['"`]([^'"`\s$]+)['"`]/gu;
// A template literal that joins a name to a directory (`dir/${name}`) names that directory; the joined names are the
// literals of the same file (a joined root).
const TEMPLATE_DIRECTORY = /`([^`\s$]+)\/\$\{/gu;
const MARKDOWN_LINK = /\]\(([^)\s]+)\)/gu;

// The API's package imports ('#user/auth/*.js') name the source file of a specifier like a relative path does.
const PACKAGE_IMPORT = /(?:\bfrom\s+|\bimport\s*\(?\s*)['"](#[^'"]+)['"]/gu;
const apiPackageImports = Object.entries(
  JSON.parse(readFileSync(resolve(repoRoot, 'apps/api/package.json'), 'utf8')).imports,
).map(([key, target]) => [key.split('*'), target['dormduri-source']]);

function packageImport(specifier) {
  // Node picks the longest matching prefix.
  const [match] = apiPackageImports
    .filter(([[prefix, suffix]]) => specifier.startsWith(prefix) && specifier.endsWith(suffix))
    .sort(([[left]], [[right]]) => right.length - left.length);
  if (!match) return undefined;
  const [[prefix, suffix], target] = match;
  const name = specifier.slice(prefix.length, specifier.length - suffix.length);
  return repoPath(
    resolve(
      repoRoot,
      'apps/api',
      target.replace('*', () => name),
    ),
  );
}

function resolvedImport(fromPath, specifier) {
  const target = specifier.startsWith('#')
    ? packageImport(specifier)
    : repoPath(resolve(repoRoot, dirname(fromPath), specifier));
  if (!target) return undefined;
  return [target, `${target}.ts`, target.replace(/\.js$/u, '.ts'), `${target}/index.ts`].find(
    (path) => tracked.has(path),
  );
}

// Which of the sources import each file, by its relative path or by its package import.
function importersOf(sources, sourceOf) {
  const importers = new Map();
  for (const path of sources) {
    const source = sourceOf(path);
    for (const match of [...source.matchAll(RELATIVE_IMPORT), ...source.matchAll(PACKAGE_IMPORT)]) {
      const target = resolvedImport(path, match[1]);
      if (target) importers.set(target, [...(importers.get(target) ?? []), path]);
    }
  }
  return importers;
}

const isApiTestFile = (path) =>
  path.startsWith('apps/api/') &&
  /\.[cm]?[jt]sx?$/u.test(path) &&
  (path.startsWith('apps/api/test/') || /\.(?:spec|test)\.[cm]?[jt]sx?$/u.test(path));

// The two test suites that read repository files outside their own project: API test files and the infra components'
// contract specs, each with its named input. A file a test reads selects the CI task that runs that test (a
// helper's reads: the suite's main task).
const READ_SUITES = {
  api: {
    task: 'api:ci:test:unit',
    sources: () => [...tracked].filter(isApiTestFile),
    // The API project's default input leaves its docker/ directory to the image target (nx.json `default`), so an API test
    // that reads an image file must name it in an input like any file outside the project.
    ownPath: (path) =>
      (path === 'apps/api' || path.startsWith('apps/api/')) &&
      path !== 'apps/api/docker' &&
      !path.startsWith('apps/api/docker/'),
    input: 'apiTestReads',
    joinedRoots: JOINED_API_TEST_ROOTS,
    nonPathLiterals: API_TEST_NON_PATH_LITERALS,
    segmentDirectories: API_TEST_SEGMENT_DIRECTORIES,
  },
  infra: {
    // The contract specs and their support module under infra/<component>/test/; a spec's reads select its component's
    // test target (test ownership), the support module's reads the observability target that imports it.
    task: 'infra-observability:ci:test',
    sources: () =>
      [...tracked].filter((path) => /^infra\/[^/]+\/test\/.+\.[cm]?[jt]sx?$/u.test(path)),
    ownPath: (path) => path === 'infra' || path.startsWith('infra/'),
    input: 'infraContractReads',
    joinedRoots: JOINED_INFRA_CONTRACT_ROOTS,
    nonPathLiterals: new Map(),
    segmentDirectories: new Map(),
  },
};

// Repository files that a suite's tests read: tracked files they name by repository path (a `#fragment` and leading
// `../` segments dropped), files under the listed directories they name, file names joined to a named joined root
// (taken from the naming file and the files that import it), and the local link targets of the documents named by a
// test that parses markdown links (its source holds the `\]\(` of a link pattern): such a test checks that each target
// exists and carries the linked heading. Link targets are not followed further, and a directory target only has to exist.
function repositoryReads({
  task,
  sources: sourceFiles,
  ownPath,
  input,
  joinedRoots,
  nonPathLiterals,
  segmentDirectories,
}) {
  const inputs = namedInputPaths(input);
  const directories = new Set();
  for (const path of tracked)
    for (let index = path.indexOf('/'); index > 0; index = path.indexOf('/', index + 1))
      directories.add(path.slice(0, index));
  const sources = sourceFiles();
  const literals = new Map(
    sources.map((path) => {
      const source = readFileSync(resolve(repoRoot, path), 'utf8');
      return [
        path,
        [...source.matchAll(PATH_LITERAL), ...source.matchAll(TEMPLATE_DIRECTORY)].map(
          (match) => match[1],
        ),
      ];
    }),
  );
  const importers = importersOf(sources, (path) => readFileSync(resolve(repoRoot, path), 'utf8'));
  const reads = new Map();
  const named = new Map();
  const documents = new Map(sources.map((path) => [path, new Set()]));
  const read = (source, path) => {
    reads.set(path, new Set([...(reads.get(path) ?? []), source]));
    if (path.endsWith('.md')) documents.get(source).add(path);
  };
  for (const [source, values] of literals)
    for (const value of values) {
      if (nonPathLiterals.get(source)?.has(value)) continue;
      const path = value
        .replace(/#.*$/u, '')
        .replace(/^(?:\.\.?\/)+/u, '')
        .replace(/\/$/u, '');
      if (!path || (!path.includes('/') && !directories.has(path))) continue;
      if (ownPath(path)) {
        // An own document still sends a link-parsing test to its link targets outside the project.
        if (path.endsWith('.md') && tracked.has(path)) documents.get(source).add(path);
        continue;
      }
      if (tracked.has(path)) read(source, path);
      else if (directories.has(path)) named.set(path, [...(named.get(path) ?? []), source]);
    }
  const listed = (directory) =>
    inputs.prefixes.some((prefix) => `${directory}/`.startsWith(prefix));
  const selectedOnly = (directory) =>
    [...tracked].every((path) => !path.startsWith(`${directory}/`) || tasksOf(path).has(task));
  const problems = [];
  for (const [segment, { directory }] of segmentDirectories) {
    if (!named.has(segment)) problems.push(`${segment}: no test names this path segment`);
    else if (!selectedOnly(directory))
      problems.push(`${directory}: a file of this directory does not select ${task}`);
  }
  for (const [directory, namedBy] of named) {
    if (listed(directory) || selectedOnly(directory) || segmentDirectories.has(directory)) continue;
    if (!joinedRoots.has(directory)) {
      problems.push(
        `${directory} (named by ${namedBy[0]}): add a listed directory or a joined root`,
      );
      continue;
    }
    for (const source of new Set(namedBy.flatMap((path) => [path, ...(importers.get(path) ?? [])])))
      for (const value of literals.get(source)) {
        const path = `${directory}/${value.replace(/^\.\//u, '').replace(/\/$/u, '')}`;
        if (tracked.has(path)) read(source, path);
        else if (directories.has(path) && !listed(path) && !selectedOnly(path))
          problems.push(
            `${path} (joined by ${source}): a joined directory must be a listed directory`,
          );
      }
  }
  for (const [source, names] of documents) {
    if (!readFileSync(resolve(repoRoot, source), 'utf8').includes('\\]\\(')) continue;
    for (const document of names)
      for (const match of readFileSync(resolve(repoRoot, document), 'utf8').matchAll(
        MARKDOWN_LINK,
      )) {
        if (/^(?:[a-z][a-z0-9+.-]*:|#)/iu.test(match[1])) continue;
        const target = repoPath(
          resolve(repoRoot, dirname(document), match[1].replace(/#.*$/u, '')),
        );
        if (tracked.has(target) && !ownPath(target))
          reads.set(target, new Set([...(reads.get(target) ?? []), source]));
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
  return { reads, problems, sources, inputs };
}

test('a file that API tests import by a package import counts those tests as its importers', () => {
  const { imports } = JSON.parse(readFileSync(resolve(repoRoot, 'apps/api/package.json'), 'utf8'));
  assert.ok(Object.keys(imports).length > 0, 'the API package must name its imports');
  for (const [key, target] of Object.entries(imports)) {
    const [directory, extension] = target['dormduri-source'].replace(/^\.\//u, '').split('*');
    const file = [...tracked].find(
      (path) => path.startsWith(`apps/api/${directory}`) && path.endsWith(extension),
    );
    assert.ok(file, `${key}: no tracked file under apps/api/${directory}`);
    const name = file.slice(`apps/api/${directory}`.length, -extension.length);
    const specifier = key.replace('*', name);
    const sources = {
      'apps/api/test/architecture/from.spec.ts': `import { a } from '${specifier}';`,
      'apps/api/test/architecture/dynamic.spec.ts': `await import('${specifier}');`,
      'apps/api/test/architecture/relative.spec.ts': `import '../../${directory}${name}.js';`,
      'apps/api/test/architecture/other.spec.ts': "import { b } from '#no-such-context/a.js';",
    };
    assert.deepEqual(
      [...importersOf(Object.keys(sources), (path) => sources[path])],
      [[file, Object.keys(sources).slice(0, 3)]],
      specifier,
    );
  }
});

let testOwners;
const ownersOf = (path) => {
  testOwners ??= testOwnership(repoRoot, ciTaskCommands(repoRoot, graph, CI_TARGETS)).owners;
  return testOwners.get(path);
};

for (const [name, suite] of Object.entries(READ_SUITES))
  test(`repository files that ${name} tests read select the task that runs them, and the ${suite.input} input has no stale entry`, () => {
    const { reads, problems, sources, inputs } = repositoryReads(suite);
    assert.ok(reads.size > 0, 'the scan must find repository files that the tests read');
    assert.deepEqual(
      sources.filter((path) => !tasksOf(path).has(REPO_POLICY_TASK)),
      [],
      'a test file of the suite must select the repository policy target, which runs this check',
    );
    assert.deepEqual(problems, []);
    const missing = [];
    for (const [path, readers] of reads)
      for (const reader of readers)
        for (const task of ownersOf(reader) ?? [suite.task])
          if (!tasksOf(path).has(task)) missing.push(`${task}: ${path} (read by ${reader})`);
    assert.deepEqual(
      [...new Set(missing)].sort(),
      [],
      `add these files to the ${suite.input} input`,
    );
    const listed = (path) => inputs.prefixes.some((prefix) => path.startsWith(prefix));
    assert.deepEqual(
      inputs.files.filter((path) => !reads.has(path) || listed(path)),
      [],
      'remove these entries: no test reads them, or a listed directory covers them',
    );
    for (const prefix of inputs.prefixes)
      for (const path of [...tracked].filter((candidate) => candidate.startsWith(prefix)))
        assert.ok(tasksOf(path).has(suite.task), path);
  });

// docs/development/ci/ci-surface-ownership.md names, for each path family, its surface, the rows a change selects, its
// status and owner, and representative paths. Each representative path and each tracked file the family cell names
// selects exactly those rows; only `전체` lines select every row, and every tracked path that selects every row matches a
// `전체` family.
const SURFACE_DOCUMENT = 'docs/development/ci/ci-surface-ownership.md';
const SURFACE_STATUSES = ['선택', '전체', 'lockfile'];
const codeSpans = (cell) => [...cell.matchAll(/`([^`]+)`/gu)].map((match) => match[1]);

function surfaceTable(markdown) {
  const surfaces = codeSpans(
    markdown.split(/^## /mu).find((section) => section.startsWith('표면 정의')) ?? '',
  ).filter((name) => /^[A-Z]/u.test(name));
  const section = markdown.split(/^## /mu).find((part) => part.startsWith('경로 family 표'));
  assert.ok(section, `${SURFACE_DOCUMENT} must keep the "경로 family 표" section`);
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
    .map(([family, surface, rows, status, owner, examples]) => ({
      family,
      surface,
      rows,
      status,
      owner,
      examples: codeSpans(examples ?? ''),
    }));
  return { surfaces, rows };
}

test('surface ownership document lines match the plan rows for every representative path', () => {
  const { surfaces, rows } = surfaceTable(
    readFileSync(resolve(repoRoot, SURFACE_DOCUMENT), 'utf8'),
  );
  assert.ok(surfaces.length > 0, 'surface definitions must name each surface in code spans');
  assert.ok(rows.length > 0, 'surface table must have rows');
  const rowIds = (path) => rowsForTasks([...tasksOf(path)]).map((row) => row.id);
  const expectedRows = (cell) => (cell === '전체' ? ROWS.map((row) => row.id) : codeSpans(cell));
  for (const status of SURFACE_STATUSES)
    assert.ok(
      rows.some((row) => row.status === status),
      `surface table must keep a ${status} row`,
    );
  for (const row of rows) {
    assert.ok(surfaces.includes(row.surface), `${row.family}: unknown surface ${row.surface}`);
    assert.ok(SURFACE_STATUSES.includes(row.status), `${row.family}: unknown status ${row.status}`);
    assert.equal(
      row.rows === '전체',
      row.status === '전체',
      `${row.family}: only 전체 lines name every row`,
    );
    for (const id of expectedRows(row.rows))
      assert.ok(
        ROWS.some((candidate) => candidate.id === id),
        `${row.family}: unknown row ${id}`,
      );
    assert.ok(codeSpans(row.owner).length > 0, `${row.family}: owner document is required`);
    for (const owner of codeSpans(row.owner))
      assert.ok(tracked.has(owner), `${row.family}: owner ${owner} is not tracked`);
    assert.ok(row.examples.length > 0, `${row.family}: representative path is required`);
    for (const path of [
      ...row.examples,
      ...codeSpans(row.family).filter((span) => tracked.has(span)),
    ]) {
      assert.ok(tracked.has(path), `${row.family}: ${path} is not tracked`);
      assert.deepEqual(rowIds(path), expectedRows(row.rows), `${row.family}: ${path}`);
    }
  }
  const everyFamilies = rows
    .filter((row) => row.status === '전체')
    .flatMap((row) => codeSpans(row.family));
  const uncovered = [...tracked]
    .filter((path) => rowIds(path).length === ROWS.length)
    .filter((path) => !everyFamilies.some((family) => matchesGlob(path, family)));
  assert.deepEqual(uncovered, [], 'every path that selects every row needs a 전체 line');
});
