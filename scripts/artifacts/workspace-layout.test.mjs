import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';

const repoRoot = resolve(import.meta.dirname, '../..');
const MANIFEST_FILES = [
  'scripts/artifacts/workspace-layout.core.json',
  'scripts/artifacts/workspace-layout.knu.json',
];
// Loaded per test so that one missing module fails each test on its own reason.
const layoutModule = () => import('./workspace-layout.mjs');
const readManifests = () =>
  Object.fromEntries(
    ['core', 'binding'].map((key, index) => [
      key,
      JSON.parse(readFileSync(resolve(repoRoot, MANIFEST_FILES[index]), 'utf8')),
    ]),
  );
const rootPath = (layout, id) => layout.roots.find((root) => root.id === id).path;
const tracked = () =>
  execFileSync('git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);

const HOST_RUNTIME_KINDS = ['claude-native', 'claude-review-packets', 'codex-native'];
const CODE_KINDS = [
  'build',
  'ci-performance',
  ...HOST_RUNTIME_KINDS,
  'dependency-automation',
  'edit-sensors',
  'evidence-selector',
  'github',
  'infra',
  'plan-impact',
  'security',
  'stress',
  'test',
].sort();

test('the core manifest and the KNU binding validate with the retention vocabulary', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  assert.equal(layout.core.schema, 'htyc-workspace-layout-core/v1');
  assert.equal(layout.binding.schema, 'htyc-workspace-layout-binding/v1');
  // The core default names no KNU root.
  assert.doesNotMatch(
    readFileSync(resolve(repoRoot, MANIFEST_FILES[0]), 'utf8'),
    /\.(?:plans|artifacts)\b|\.local-docs|knu/iu,
  );
  assert.deepEqual(layout.core.retentionClasses, [
    'current-input',
    'regenerable-output',
    'historical-observation',
    'sensitive-or-undetermined',
  ]);
  assert.deepEqual([...layout.toolKinds.keys()].sort(), CODE_KINDS);
  for (const kind of HOST_RUNTIME_KINDS) {
    assert.equal(layout.toolKinds.get(kind).overridable, false, kind);
    assert.deepEqual(layout.toolKinds.get(kind).retention, {
      class: 'current-input',
      until: 'task-settled',
    });
  }
  for (const kind of ['ci-performance', 'stress', 'edit-sensors', 'evidence-selector'])
    assert.deepEqual(layout.toolKinds.get(kind).retention, { class: 'historical-observation' });
  // The sandboxed Codex sensor CLI writes inside the workspace only, so the activation records are never redirected.
  assert.equal(layout.toolKinds.get('edit-sensors').overridable, false);
  // review-run reads the selector index of the checkout's base and writes the shadow record beside the round's packet
  // files (OSS-RL P7 RED 6·7), so neither is redirected either.
  assert.equal(layout.toolKinds.get('evidence-selector').overridable, false, 'P7 RED 7');
  assert.deepEqual(layout.toolKinds.get('test').retention, { class: 'regenerable-output' });
  for (const root of layout.roots)
    if (root.tracking === 'tracked') assert.equal(root.retention, undefined, root.id);
  assert.equal(
    layout.roots.find((root) => root.id === 'artifact-plans').retention.until,
    'plan-closed',
  );
});

// Closed lists: the core creator vocabulary and the fields a binding root uses. A new value or field changes them here.
const CORE_CREATORS = ['core-scaffold', 'host-adapter', 'human', 'repository-script'];
const BINDING_ROOT_FIELDS = [
  'archive',
  'children',
  'copy',
  'core',
  'creator',
  'id',
  'kind',
  'lifecycleDirectories',
  'overridable',
  'path',
  'protectedRuntime',
  'purpose',
  'retention',
  'reviewInput',
  'ruleOwner',
  'trackedFiles',
  'trackedFilesOwner',
  'tracking',
];

test('the core creators and the binding root fields are the expected closed lists', () => {
  const { core, binding } = readManifests();
  // One comparison, so a failure shows both lists.
  assert.deepEqual(
    {
      creators: core.creators,
      outsideFields: binding.roots.flatMap((root) =>
        Object.keys(root)
          .filter((field) => !BINDING_ROOT_FIELDS.includes(field))
          .map((field) => `${root.id}.${field}`),
      ),
    },
    { creators: CORE_CREATORS, outsideFields: [] },
  );
});

test('manifest validation rejects unknown fields, values outside the vocabulary and dangling ids', async () => {
  const { validateWorkspaceLayout } = await layoutModule();
  const mutations = [
    ['unknown root field', ({ binding }) => (binding.roots[0].color = 'blue')],
    [
      'class outside the vocabulary',
      ({ binding }) => (binding.roots[0].retention = { class: 'old' }),
    ],
    [
      'until on a tracked root',
      ({ binding }) =>
        (binding.roots.find((root) => root.tracking === 'tracked').retention = {
          class: 'current-input',
          until: 'plan-closed',
        }),
    ],
    ['duplicate path', ({ binding }) => (binding.roots[1].path = binding.roots[0].path)],
    ['retired root target', ({ binding }) => (binding.retiredRoots[0].use = 'nowhere')],
    ['core id', ({ binding }) => (binding.roots[0].core = 'nowhere')],
    ['kind without class', ({ binding }) => delete binding.toolKinds[0].retention],
    [
      'reviewInput other than true',
      ({ binding }) => (binding.roots.find((root) => root.reviewInput).reviewInput = false),
    ],
    [
      'overridable other than true',
      ({ binding }) => (binding.roots.find((root) => root.overridable).overridable = 'yes'),
    ],
    ['path escape', ({ binding }) => (binding.roots[0].path = '../outside')],
    ['schema', ({ core }) => (core.schema = 'unknown-layout/v1')],
    // The guard matches these values against one path segment.
    ['retired root name with a slash', ({ binding }) => (binding.retiredRoots[0].name = 'a/b')],
    ['guard exclusion with a slash', ({ binding }) => binding.guardExclusions.push('apps/web/out')],
  ];
  for (const [name, mutate] of mutations) {
    const manifests = readManifests();
    mutate(manifests);
    assert.throws(
      () => validateWorkspaceLayout(manifests),
      /workspace layout manifest is invalid/u,
      name,
    );
  }
  assert.doesNotThrow(() => validateWorkspaceLayout(readManifests()));
});

test('the core manifest holds the .htyc workspace, its tracked allowlist, size limits and the checkpoint rule', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const { core } = loadWorkspaceLayout();
  const workspace = core.roots.filter(
    (root) => root.path === '.htyc' || root.path.startsWith('.htyc/'),
  );
  // Plan 1절 `.htyc` table: default-deny, tracked config·.gitignore·baselines·artifacts README·plans, vendored vendor.
  assert.deepEqual(
    workspace.map((root) => [
      root.id,
      root.path,
      root.kind,
      root.tracking,
      root.trackedFiles ?? null,
      root.modes ?? null,
      root.ignorable ?? false,
    ]),
    [
      ['workspace', '.htyc', 'directory', 'ignored', null, null, false],
      ['gitignore', '.htyc/.gitignore', 'file', 'tracked', null, null, false],
      ['config', '.htyc/config.json', 'file', 'tracked', null, null, false],
      ['baselines', '.htyc/baselines', 'directory', 'tracked', null, null, false],
      ['artifacts', '.htyc/artifacts', 'directory', 'ignored', ['README.md'], null, false],
      ['state', '.htyc/state', 'directory', 'ignored', null, null, false],
      ['plans', '.htyc/plans', 'directory', 'tracked', null, null, true],
      ['vendor', '.htyc/vendor', 'directory', 'tracked', null, ['vendored'], false],
    ],
  );
  assert.deepEqual(core.repositoryModes, ['managed', 'vendored']);
  assert.deepEqual(core.trackedScope, { workspace: 'workspace', fileBytes: 128 * 1024 });
  assert.deepEqual(workspace.find((root) => root.id === 'vendor').limits, {
    fileBytes: 256 * 1024,
    totalBytes: 4 * 1024 * 1024,
  });
  assert.deepEqual(core.checkpoint, {
    root: 'plans',
    heading: 'Checkpoint',
    required: ['상태', '다음 행동'],
    optional: ['결정', '근거', 'blocker'],
    lineWidth: 100,
    maxLines: 2,
  });
  assert.deepEqual(
    core.roots.filter((root) => root.indexReadme).map((root) => root.path),
    ['docs/product', 'docs/policies', 'docs/architecture'],
  );
});

test('manifest validation rejects consumer fields outside their rules', async () => {
  const { validateWorkspaceLayout } = await layoutModule();
  const root = (core, id) => core.roots.find((entry) => entry.id === id) ?? {};
  const mutations = [
    [
      'mode outside the vocabulary',
      ({ core }) => (root(core, 'vendor').modes = ['hosted']),
      /modes/u,
    ],
    ['mode on an ignored root', ({ core }) => (root(core, 'state').modes = ['vendored']), /modes/u],
    ['ignorable ignored root', ({ core }) => (root(core, 'state').ignorable = true), /ignorable/u],
    ['zero limit', ({ core }) => (root(core, 'vendor').limits = { fileBytes: 0 }), /limits/u],
    ['empty limits', ({ core }) => (root(core, 'vendor').limits = {}), /limits/u],
    [
      'index README on a file',
      ({ core }) => (root(core, 'config').indexReadme = true),
      /indexReadme/u,
    ],
    [
      'unknown workspace',
      ({ core }) => core.trackedScope && (core.trackedScope.workspace = 'nowhere'),
      /trackedScope/u,
    ],
    [
      'tracked workspace',
      ({ core }) => (root(core, 'workspace').tracking = 'tracked'),
      /trackedScope/u,
    ],
    [
      'workspace without its .gitignore',
      ({ core }) => (core.roots = core.roots.filter((entry) => entry.id !== 'gitignore')),
      /\.gitignore/u,
    ],
    [
      'negative file limit',
      ({ core }) => core.trackedScope && (core.trackedScope.fileBytes = -1),
      /trackedScope/u,
    ],
    ['field in both lists', ({ core }) => core.checkpoint?.optional.push('상태'), /checkpoint/u],
    ['field name with a colon', ({ core }) => core.checkpoint?.optional.push('a:b'), /checkpoint/u],
    [
      'unknown checkpoint root',
      ({ core }) => core.checkpoint && (core.checkpoint.root = 'nowhere'),
      /checkpoint/u,
    ],
    [
      'zero line limit',
      ({ core }) => core.checkpoint && (core.checkpoint.maxLines = 0),
      /checkpoint/u,
    ],
    [
      'binding root without core reusing a core id',
      ({ binding }) => (binding.roots.find((entry) => entry.id === 'tools').id = 'vendor'),
      /core root id/u,
    ],
    [
      'work kind named after the consumer command',
      ({ core }) => (core.workKinds[0].id = 'consumer'),
      /is the scaffold consumer command/u,
    ],
    [
      'consumer field on a binding root',
      ({ binding }) => (binding.roots[0].limits = { fileBytes: 1 }),
      /unknown field limits/u,
    ],
  ];
  for (const [name, mutate, reason] of mutations) {
    const manifests = readManifests();
    mutate(manifests);
    assert.throws(
      () => validateWorkspaceLayout(manifests),
      (error) =>
        /workspace layout manifest is invalid/u.test(error.message) && reason.test(error.message),
      name,
    );
  }
  assert.doesNotThrow(() => validateWorkspaceLayout(readManifests()));
});

// Plan unit directories (OSS-SCAFFOLD P1d): `<plans root>/<Plan ID>/` or `<plans root>/<umbrella>/<bounded>/`, each
// with plan.md and work/. Host runtime records live in their own state root, below which each runtime kind has a
// directory.
const RUNTIME_KINDS = [...HOST_RUNTIME_KINDS, 'edit-sensors'].sort();
const GUIDE = 'docs/development/agent-workflows/workspace-layout.md';

test('the manifests hold the plan unit shape, the state root and the runtime kind marker', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const { core, binding } = layout;
  const coreRoot = (id) => core.roots.find((root) => root.id === id);
  const root = (id) => layout.roots.find((entry) => entry.id === id);
  assert.deepEqual(core.planUnits, {
    root: 'plans',
    depth: 2,
    planFile: 'plan.md',
    workDirectory: 'work',
  });
  assert.equal(coreRoot('plans').children, 'plan-units');
  assert.equal(coreRoot('state').children, 'state-kinds');
  assert.equal(root('plans').children, 'plan-units');
  assert.deepEqual(root('plans').lifecycleDirectories, ['cancelled', 'finished', 'pending']);
  // What the legacy shape removal deletes: the old evidence root and the supporting plan directory.
  assert.deepEqual(
    { roots: binding.transition.roots, planDirectories: binding.transition.planDirectories },
    { roots: ['artifact-plans'], planDirectories: ['supporting'] },
  );
  assert.ok(binding.transition.removedBy, 'the transition names what removes it');
  assert.deepEqual(
    [
      root('state').core,
      root('state').path,
      root('state').children,
      root('state').copy,
      root('state').creator,
    ],
    ['state', '.artifacts/state', 'state-kinds', 'forbidden', ['host-adapter']],
  );
  assert.ok(root('artifacts').children.names.includes('state'));
  // The Codex hook records stay in the protected runtime place a workspace-write child cannot write.
  assert.equal(root('codex-hook-state').core, undefined);
  assert.equal(root('codex-hook-state').protectedRuntime, true);
  assert.deepEqual(
    [...layout.toolKinds.values()]
      .filter((kind) => kind.root === 'state')
      .map((kind) => kind.name)
      .sort(),
    RUNTIME_KINDS,
  );
  assert.equal(
    [...layout.toolKinds.values()].filter((kind) => 'root' in kind && kind.root !== 'state').length,
    0,
  );
  for (const id of ['plans', 'artifacts', 'artifact-plans', 'tools', 'state'])
    assert.equal(root(id).ruleOwner, GUIDE, id);
});

test('manifest validation rejects a layout without the plan unit shape, the state root or the runtime kind marker', async () => {
  const { validateWorkspaceLayout } = await layoutModule();
  const root = (roots, id) => roots.find((entry) => entry.id === id) ?? {};
  const stateKinds = (binding) => binding.toolKinds.filter((kind) => kind.root === 'state');
  const mutations = [
    ['core without the plan unit rule', ({ core }) => delete core.planUnits],
    [
      'core plans root without the unit shape',
      ({ core }) => (root(core.roots, 'plans').children = 'markdown-only'),
    ],
    [
      'core state root without the kind list',
      ({ core }) => delete root(core.roots, 'state').children,
    ],
    ['unit depth zero', ({ core }) => core.planUnits && (core.planUnits.depth = 0)],
    [
      'work directory with a slash',
      ({ core }) => core.planUnits && (core.planUnits.workDirectory = 'work/evidence'),
    ],
    [
      'plan file outside Markdown',
      ({ core }) => core.planUnits && (core.planUnits.planFile = 'plan.txt'),
    ],
    [
      'binding plans root without the unit shape',
      ({ binding }) => (root(binding.roots, 'plans').children = 'markdown-only'),
    ],
    [
      'binding without a state root',
      ({ binding }) => (binding.roots = binding.roots.filter((entry) => entry.id !== 'state')),
    ],
    [
      'state root with the tool kind rule',
      ({ binding }) => (root(binding.roots, 'state').children = 'tool-kinds'),
    ],
    [
      'no runtime kind marker',
      ({ binding }) => binding.toolKinds.forEach((kind) => delete kind.root),
    ],
    [
      'runtime kind marker naming the tools root',
      ({ binding }) => stateKinds(binding).forEach((kind) => (kind.root = 'tools')),
    ],
    [
      'overridable runtime kind',
      ({ binding }) => stateKinds(binding).forEach((kind) => (kind.overridable = true)),
    ],
    [
      'two binding roots for the core state root',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').core = 'state'),
    ],
    [
      'protected runtime flag other than true',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').protectedRuntime = 'yes'),
    ],
    [
      'work as a lifecycle directory',
      ({ binding }) => root(binding.roots, 'plans').lifecycleDirectories?.push('work'),
    ],
    [
      'lifecycle directories outside the unit root',
      ({ binding }) => (root(binding.roots, 'tools').lifecycleDirectories = ['finished']),
    ],
    [
      'work as a transition plan directory',
      ({ binding }) => binding.transition?.planDirectories.push('work'),
    ],
    [
      'transition root that is no binding root',
      ({ binding }) => binding.transition?.roots.push('nowhere'),
    ],
    [
      'transition without removedBy',
      ({ binding }) => binding.transition && delete binding.transition.removedBy,
    ],
  ];
  for (const [name, mutate] of mutations) {
    const manifests = readManifests();
    mutate(manifests);
    assert.throws(
      () => validateWorkspaceLayout(manifests),
      /workspace layout manifest is invalid/u,
      name,
    );
  }
  assert.doesNotThrow(() => validateWorkspaceLayout(readManifests()));
});

// Each rule names its own error, so a broken rule does not hide behind another error the same layout raises (P1d
// mutation sweep: the name list, transition, protected runtime and mapped child rules).
test('manifest validation names the rule a layout breaks', async () => {
  const { validateWorkspaceLayout } = await layoutModule();
  const root = (roots, id) => roots.find((entry) => entry.id === id);
  const lifecycle = 'lifecycleDirectories lists directory names of the plan unit root';
  const protectedPlace = 'a protected runtime place is an ignored, uncopied root without core';
  const rows = [
    [
      'lifecycle directory that is no name',
      ({ binding }) => root(binding.roots, 'plans').lifecycleDirectories.push('old/2026'),
      lifecycle,
    ],
    [
      'lifecycle directory listed twice',
      ({ binding }) => root(binding.roots, 'plans').lifecycleDirectories.push('finished'),
      lifecycle,
    ],
    [
      'transition plan directory naming a lifecycle directory',
      ({ binding }) => binding.transition.planDirectories.push('finished'),
      'transition planDirectories lists directory names other than',
    ],
    [
      'tracked protected runtime place',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').tracking = 'tracked'),
      protectedPlace,
    ],
    [
      'copyable protected runtime place',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').copy = 'allowed'),
      protectedPlace,
    ],
    [
      'protected runtime place with a core root',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').core = 'artifacts'),
      protectedPlace,
    ],
    [
      'root without core taking a mapped child rule',
      ({ binding }) => (root(binding.roots, 'codex-hook-state').children = 'plan-units'),
      'children must match core root',
    ],
  ];
  for (const [name, mutate, message] of rows) {
    const manifests = readManifests();
    mutate(manifests);
    assert.throws(
      () => validateWorkspaceLayout(manifests),
      (error) => error.message.includes(message),
      name,
    );
  }
});

test('a directory below the plans root is a unit, its work directory, a fixed or transition directory, or invalid', async () => {
  const { loadWorkspaceLayout, planUnitRule, planDirectoryPlace } = await layoutModule();
  const rule = planUnitRule(loadWorkspaceLayout());
  assert.deepEqual(rule, {
    root: '.plans',
    depth: 2,
    planFile: 'plan.md',
    workDirectory: 'work',
    lifecycleDirectories: ['cancelled', 'finished', 'pending'],
    transitionDirectories: ['supporting'],
  });
  const place = (path) => planDirectoryPlace(path ? path.split('/') : [], rule);
  // A staging copy keeps the plans root's relative path below plan-drafts/.
  const staging = `umbrella/bounded/work/p1/plan-drafts/${rule.root}/umbrella/bounded`;
  const cases = [
    ['', 'root'],
    ['finished', 'fixed'],
    ['finished/a', 'fixed'],
    ['supporting/umbrella', 'transition'],
    ['umbrella', 'unit'],
    ['umbrella/bounded', 'unit'],
    ['umbrella/work', 'work'],
    ['umbrella/work/2026-12-07/conductor', 'work'],
    ['umbrella/bounded/work', 'work'],
    [staging, 'work'],
  ];
  assert.deepEqual(
    cases.map(([path]) => [path, place(path).place]),
    cases,
  );
  // The unit a work directory belongs to.
  assert.deepEqual(place('a/b/work/p1/review').unit, ['a', 'b']);
  assert.deepEqual(place('a/work').unit, ['a']);
  // `work` is never a unit name, and a unit is at most two levels deep.
  for (const path of ['work', 'work/a', 'a/b/c', 'a/b/c/work'])
    assert.equal(place(path).place, 'invalid', path);
});

// The place the location model gives an old-shape path, and none for a path outside its rules or with an empty or dot
// segment (P1d mutation sweep: locationModelPath segment guard). Root paths come from the manifest.
test('the location model place of an old-shape path, and none outside its rules or with an empty or dot segment', async () => {
  const { loadWorkspaceLayout, locationModelPath, planUnitRule } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const tools = rootPath(layout, 'tools');
  const state = rootPath(layout, 'state');
  const evidence = rootPath(layout, 'artifact-plans');
  const { root: plans, workDirectory: work } = planUnitRule(layout);
  const cases = [
    [`${tools}/claude-native/t/task.json`, `${state}/claude-native/t/task.json`],
    [`${tools}/evidence-selector/x.json`, null],
    [`${evidence}/u/b/p1/r.md`, `${plans}/u/b/${work}/p1/r.md`],
    [`${evidence}/u/u/2026-12-07/n.md`, `${plans}/u/${work}/2026-12-07/n.md`],
    [`${evidence}/u/b`, null],
    ['docs/x.md', null],
    [42, null],
  ];
  for (const [path, expected] of cases)
    assert.equal(locationModelPath(path, layout), expected, String(path));
  for (const path of [
    `${tools}/claude-native//t`,
    `${tools}/claude-native/./t`,
    `${tools}/claude-native/../t`,
    `${evidence}/u//b/r.md`,
    `${evidence}/u/b/./r.md`,
    `${evidence}/u/b/../r.md`,
  ])
    assert.equal(locationModelPath(path, layout), null, path);
});

// The work directory is given only for a clean path below the plans root (P1d mutation sweep: unitWorkDirectory guards).
test('the unit work directory is given only for a clean repository-relative path below the plans root', async () => {
  const { loadWorkspaceLayout, planUnitRule, unitWorkDirectory } = await layoutModule();
  const rule = planUnitRule(loadWorkspaceLayout());
  const work = (path) => unitWorkDirectory(path, rule);
  assert.equal(
    work(`${rule.root}/umbrella/bounded/work/p1/r.json`),
    `${rule.root}/umbrella/bounded/work`,
  );
  assert.equal(work(`${rule.root}/umbrella/work/`), `${rule.root}/umbrella/work`);
  // Outside the plans root, also when what follows a prefix of the root's length reads as a unit work path.
  for (const path of [
    `${'x'.repeat(rule.root.length)}/umbrella/work/r.json`,
    'umbrella/work/r.json',
    42,
    undefined,
  ])
    assert.equal(work(path), null, String(path));
  for (const path of [
    `${rule.root}/umbrella//work/r.json`,
    `${rule.root}/umbrella/./work/r.json`,
    `${rule.root}/umbrella/../umbrella/work/r.json`,
    `${rule.root}/umbrella/r.json`,
    `${rule.root}/finished/umbrella/work/r.json`,
  ])
    assert.equal(work(path), null, path);
});

// Root constants that host wiring still holds as literals. Each one is compared with the manifest until the wiring
// reads the manifest itself.
async function namedConstants() {
  const { PLAN_ROOT } = await import('../agents/common/plan-store.mjs');
  const { DEFAULT_ARTIFACTS_DIRECTORY } = await import('./paths.mjs');
  const codexHook = await import('../../.codex/hooks/knu-subagent-hooks.mjs');
  const { HOOK_RECORD_DIRECTORY } = await import('../agents/codex/subagent-hook-records.mjs');
  const { REVIEW_INPUT_RECORD_DIRS, REVIEW_EVIDENCE_ROOT } =
    await import('../agents/claude/native-session.mjs');
  // The CI target inputs (nx.json named inputs) that name an ignored root as a workspace directory.
  const { namedInputs } = JSON.parse(readFileSync(resolve(repoRoot, 'nx.json'), 'utf8'));
  const inputRoots = Object.values(namedInputs)
    .flat()
    .map((entry) => /^\{workspaceRoot\}\/([^*{}/]+(?:\/[^*{}/]+)*)\/\*\*\/\*$/u.exec(entry)?.[1])
    .filter(Boolean)
    .map((path) => `${path}/`);
  const source = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
  return {
    PLAN_ROOT,
    DEFAULT_ARTIFACTS_DIRECTORY,
    RECORD_DIRECTORY: codexHook.RECORD_DIRECTORY,
    REGISTRY_DIRECTORY: codexHook.REGISTRY_DIRECTORY,
    HOOK_RECORD_DIRECTORY,
    REVIEW_INPUT_RECORD_DIRS,
    REVIEW_EVIDENCE_ROOT,
    CI_INPUT_ROOTS: [...new Set(inputRoots)],
  };
}

function namedConstantMismatches(layout, actual) {
  const path = (id) => rootPath(layout, id);
  const ignored = layout.roots.filter((root) => root.tracking === 'ignored');
  // Ignored roots whose tracked files change in a PR are CI target inputs (the repository policy and agent workflow
  // targets read them), except the plans root: no CI target reads `.plans/`, so a change there keeps every row
  // (fail-open, Owner S6PR-Q5).
  const inputRootsExpected = ignored
    .filter((root) => (root.trackedFiles || root.trackedFilesOwner) && root.id !== 'plans')
    .map((root) => `${root.path}/`)
    .sort();
  const ignoredNamed = new Set(ignored.map((root) => `${root.path}/`));
  const expected = {
    PLAN_ROOT: path('plans'),
    DEFAULT_ARTIFACTS_DIRECTORY: path('tools'),
    RECORD_DIRECTORY: `${path('codex-hook-state')}/knu-subagent-hooks`,
    // The Codex registry is a runtime kind below the state root; the hook records stay in the protected place.
    REGISTRY_DIRECTORY: `${path('state')}/codex-native`,
    HOOK_RECORD_DIRECTORY: `${path('codex-hook-state')}/knu-subagent-hooks`,
    REVIEW_INPUT_RECORD_DIRS: layout.roots
      .filter((root) => root.reviewInput)
      .map((root) => `${root.path}/`)
      .sort(),
    // Review evidence (runner outputs, reproduction logs) stays under the artifacts root or a plan unit work/.
    REVIEW_EVIDENCE_ROOT: path('artifacts'),
    CI_INPUT_ROOTS: inputRootsExpected,
  };
  const observed = {
    ...actual,
    REVIEW_INPUT_RECORD_DIRS: [...actual.REVIEW_INPUT_RECORD_DIRS].sort(),
    CI_INPUT_ROOTS: actual.CI_INPUT_ROOTS.filter((entry) => ignoredNamed.has(entry)).sort(),
  };
  return Object.keys(expected)
    .filter((name) => JSON.stringify(observed[name]) !== JSON.stringify(expected[name]))
    .map((name) => ({ name, expected: expected[name], observed: observed[name] }));
}

test('root constants held by host wiring match the manifest', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  assert.ok(layout.toolKinds.has('codex-native'));
  const actual = await namedConstants();
  assert.deepEqual(namedConstantMismatches(layout, actual), []);
  assert.ok(
    !actual.CI_INPUT_ROOTS.includes(`${rootPath(layout, 'plans')}/`),
    'no CI input reads the plans root',
  );
  // Control: a single changed constant or CI input root is reported by name.
  for (const [name, value] of [
    ['PLAN_ROOT', '.plan'],
    ['DEFAULT_ARTIFACTS_DIRECTORY', '.artifacts/tool'],
    ['REVIEW_INPUT_RECORD_DIRS', actual.REVIEW_INPUT_RECORD_DIRS.slice(1)],
    ['REVIEW_EVIDENCE_ROOT', '.artifacts/state'],
    ['CI_INPUT_ROOTS', actual.CI_INPUT_ROOTS.filter((entry) => entry !== '.artifacts/')],
    ['CI_INPUT_ROOTS', [...actual.CI_INPUT_ROOTS, '.plans/']],
  ])
    assert.deepEqual(
      namedConstantMismatches(layout, { ...actual, [name]: value }).map((m) => m.name),
      [name],
    );
});

// Non-agent rules are the ones whose first path segment is no manifest root. A rule with a slash under a tracked
// top-level directory cannot create a top-level entry; every other one belongs on the guard exclusion list.
function exclusionMismatches(layout, gitignore, trackedTopLevel) {
  const lines = gitignore.split('\n').map((line) => line.trim());
  const manifestTop = new Set(layout.roots.map((root) => root.path.split('/')[0]));
  const exclusions = new Set(layout.guardExclusions);
  const unclassified = [];
  for (const rule of lines) {
    if (!rule || rule.startsWith('#') || rule.startsWith('!')) continue;
    const top = rule.replace(/^\//u, '').split('/')[0];
    if (manifestTop.has(top) || exclusions.has(rule)) continue;
    if (rule.replace(/^\/|\/$/gu, '').includes('/') && trackedTopLevel.has(top)) continue;
    unclassified.push(rule);
  }
  return { missing: layout.guardExclusions.filter((rule) => !lines.includes(rule)), unclassified };
}

test('the guard exclusion list is the non-agent .gitignore rules that can create a top-level entry', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const gitignore = readFileSync(resolve(repoRoot, '.gitignore'), 'utf8');
  const trackedTopLevel = new Set(tracked().map((path) => path.split('/')[0]));
  assert.deepEqual(exclusionMismatches(layout, gitignore, trackedTopLevel), {
    missing: [],
    unclassified: [],
  });
  assert.equal(layout.guardExclusions.length, 15);
  assert.ok(layout.guardExclusions.includes('next-env.d.ts'));
  // Controls: a new global rule must be classified, a dropped .gitignore rule leaves the list.
  assert.deepEqual(
    exclusionMismatches(layout, `${gitignore}\n*.cache-tmp\n`, trackedTopLevel).unclassified,
    ['*.cache-tmp'],
  );
  assert.deepEqual(
    exclusionMismatches(layout, gitignore.replace(/^\.vercel$/mu, ''), trackedTopLevel).missing,
    ['.vercel'],
  );
});

// Root literal scan. Universe: tracked scripts and configuration outside the app packages, without tests (the infra
// contract specs under infra/<component>/test/ lived under apps/api before they moved there), fixtures (their test guards
// them) and the manifests themselves. A literal is a root name that is neither in a whole-line comment nor a property access
// (`value.artifacts`, `value?.artifacts`) or a spread identifier (`...artifacts`); an escaped regex root is a literal.
const ROOT_NAME = /\.plans\b|\.codex.{0,2}state|\.local-docs|\.artifacts/gu;
const COMMENT_LINE = /^(?:\/\/|\/\*|\*|#)/u;

function scanUniverse(paths) {
  return paths.filter(
    (path) =>
      /\.(?:mjs|js|ts|cjs|sh|py|json|toml)$/u.test(path) &&
      !/^(?:apps|packages)\//u.test(path) &&
      !/\.test\.|\/test\/|__tests__|\/fixtures\//u.test(path) &&
      !MANIFEST_FILES.includes(path),
  );
}

function literalTokens(line) {
  if (COMMENT_LINE.test(line.trim())) return [];
  return [...line.matchAll(ROOT_NAME)]
    .filter((match) => !/[\w$)\]?.]/u.test(line[match.index - 1] ?? ''))
    .map((match) => match[0].replaceAll('\\', ''));
}

// Allowlist entries of one scan: old-shape entries belong to the old-shape scan, every other entry to the root scan.
const entriesOf = (layout, oldShape) =>
  layout.rootLiteralAllowlist.filter((entry) => (entry.category === 'old-shape') === oldShape);

function rootLiteralViolations(layout, files) {
  const roots = new Set(layout.roots.map((root) => root.path));
  const allowed = new Map(
    entriesOf(layout, false).map((entry) => [`${entry.file}\0${entry.text}`, entry.count ?? 1]),
  );
  const seen = new Map();
  const notManifestRoot = new Set();
  for (const [file, text] of files)
    for (const line of text.split('\n')) {
      const tokens = literalTokens(line);
      if (!tokens.length) continue;
      const key = `${file}\0${line.trim()}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      for (const token of tokens) if (!roots.has(token)) notManifestRoot.add(`${file}: ${token}`);
    }
  for (const entry of entriesOf(layout, false))
    for (const token of literalTokens(entry.text))
      if (!roots.has(token)) notManifestRoot.add(`allowlist ${entry.file}: ${token}`);
  const show = (key) => key.replace('\0', ': ');
  return {
    unlisted: [...seen]
      .filter(([key, count]) => count > (allowed.get(key) ?? 0))
      .map(([key]) => show(key)),
    notManifestRoot: [...notManifestRoot].sort(),
    stale: [...allowed]
      .filter(([key, count]) => (seen.get(key) ?? 0) < count)
      .map(([key]) => show(key)),
  };
}

const repositoryFiles = () =>
  scanUniverse(tracked()).map((path) => [path, readFileSync(resolve(repoRoot, path), 'utf8')]);

test('root literals in tracked scripts are manifest roots on the per-file allowlist', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  assert.deepEqual(rootLiteralViolations(layout, repositoryFiles()), {
    unlisted: [],
    notManifestRoot: [],
    stale: [],
  });
  for (const entry of entriesOf(layout, false)) assert.equal(entry.transition, 'P4', entry.file);
});

test('the root literal scan reports new literals and renamed roots and skips fixtures, comments and properties', async () => {
  const { loadWorkspaceLayout, validateWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const files = repositoryFiles();
  // A literal added to a scanned file.
  const added = files.map(([path, text]) =>
    path === 'scripts/agents/common/plan-impact.mjs'
      ? [path, `${text}\nconst extra = '.artifacts/x';\n`]
      : [path, text],
  );
  assert.deepEqual(rootLiteralViolations(layout, added).unlisted, [
    "scripts/agents/common/plan-impact.mjs: const extra = '.artifacts/x';",
  ]);
  // A manifest root renamed without touching the allowlist.
  const manifests = readManifests();
  manifests.binding.roots.find((root) => root.id === 'plans').path = '.plan';
  const renamed = rootLiteralViolations(validateWorkspaceLayout(manifests), files);
  assert.ok(
    renamed.notManifestRoot.some((entry) => entry.endsWith(': .plans')),
    renamed.notManifestRoot,
  );
  // Comments and property access are not literals; an escaped regex root is.
  const probe = [
    '// see the .plans root',
    ' * .artifacts in a block comment',
    'const x = value.artifacts;',
    'const y = result.plans.map(f);',
    'const w = inventory?.artifacts ?? null;',
    'return { ...artifacts, total };',
    'const z = /^\\.codex\\/state/u;',
  ].join('\n');
  assert.deepEqual(rootLiteralViolations(layout, [['scripts/git/probe.mjs', probe]]).unlisted, [
    'scripts/git/probe.mjs: const z = /^\\.codex\\/state/u;',
  ]);
  // Fixtures, tests (the infra components' contract specs under test/ included), app packages and the manifests stay
  // outside the universe; a top-level cross-app e2e spec stays inside.
  assert.deepEqual(
    scanUniverse([
      'scripts/ci/agents/common/fixtures/workflow-document-owners.json',
      'scripts/git/workspace-layout-check.test.mjs',
      'apps/api/test/stress/docker/run-dockerized-smoke.mjs',
      'infra/user-host/test/deployment-infra.spec.ts',
      ...MANIFEST_FILES,
      'e2e/legal.spec.ts',
      'scripts/git/workspace-layout-check.mjs',
    ]),
    ['e2e/legal.spec.ts', 'scripts/git/workspace-layout-check.mjs'],
  );
});

// Hook handlers import paths.mjs and plan-store at module load. A missing or broken manifest must not change what
// they return, because no handler reads it: paths.mjs reads it only under an override.
function scriptCopy(t, mutate) {
  const root = realpathSync(mkdtempSync(resolve(tmpdir(), 'knu-layout-scripts-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const directory of ['scripts/agents', 'scripts/artifacts'])
    cpSync(resolve(repoRoot, directory), resolve(root, directory), {
      recursive: true,
      filter: (source) => !source.endsWith('.test.mjs'),
    });
  mutate(root);
  return root;
}

function hookRuns(t, scripts) {
  const project = realpathSync(mkdtempSync(resolve(tmpdir(), 'knu-layout-project-')));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q'], { cwd: project });
  writeFileSync(resolve(project, 'a.txt'), 'x\n');
  const session = '11111111-2222-4333-8444-555555555555';
  const run = (args, event) => {
    const result = spawnSync(
      process.execPath,
      [resolve(scripts, 'scripts/agents/claude/native-session.mjs'), ...args],
      {
        cwd: project,
        env: { ...process.env, CLAUDE_PROJECT_DIR: project },
        input: JSON.stringify(event),
        encoding: 'utf8',
      },
    );
    return { status: result.status, stdout: result.stdout.replaceAll(scripts, '<scripts>') };
  };
  return [
    run(['--hook'], {
      hook_event_name: 'SessionStart',
      session_id: session,
      source: 'startup',
      cwd: project,
    }),
    run(['--hook', '--file-guard'], {
      hook_event_name: 'PreToolUse',
      session_id: session,
      tool_name: 'Edit',
      tool_input: { file_path: resolve(project, 'a.txt'), old_string: 'x', new_string: 'y' },
    }),
  ];
}

// Old-shape literal scan (OSS-SCAFFOLD P1d). Surface: the agent workflow documents and code (docs/development, scripts,
// .claude, .agents, .codex, AGENTS.md, CLAUDE.md, the artifact README and the tracked plan READMEs), the manifests
// excepted. An old-shape literal is a runtime kind below the tools root, an old plan transition directory or the old
// plan evidence root written as a template (`<…>`); `.codex/state` is a protected runtime place, not an old shape. Each
// line holding one needs an old-shape allowlist entry, which the transition removal takes away. The literals are built
// from the manifest so this file holds none.
const OLD_SHAPE_SURFACE =
  /^(?:docs\/development\/|scripts\/|\.claude\/|\.agents\/|\.codex\/)|^(?:AGENTS|CLAUDE)\.md$|^\.artifacts\/README\.md$|^\.plans\/(?:[^/]+\/)*README\.md$/u;
const OLD_SHAPE_TEXT = /\.(?:md|mjs|js|cjs|ts|json|toml|sh|py|ya?ml|txt)$/u;

function oldShapeLiterals(layout) {
  const path = (id) => rootPath(layout, id);
  const runtime = [...layout.toolKinds]
    .filter(([, kind]) => kind.root === 'state')
    .map(([name]) => name);
  return [
    ...runtime.map((kind) => `${path('tools')}/${kind}`),
    ...(layout.binding.transition?.planDirectories ?? []).map(
      (name) => `${path('plans')}/${name}/<`,
    ),
    ...(layout.binding.transition?.roots ?? []).map((id) => `${path(id)}/<`),
  ];
}

function oldShapeViolations(layout, files) {
  const literals = oldShapeLiterals(layout);
  const allowed = new Map(
    entriesOf(layout, true).map((entry) => [`${entry.file}\0${entry.text}`, entry.count ?? 1]),
  );
  const seen = new Map();
  for (const [file, text] of files) {
    if (!OLD_SHAPE_SURFACE.test(file) || MANIFEST_FILES.includes(file)) continue;
    for (const line of text.split('\n')) {
      const plain = line.replaceAll('\\', '');
      if (!literals.some((literal) => plain.includes(literal))) continue;
      const key = `${file}\0${line.trim()}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  const show = (key) => key.replace('\0', ': ');
  return {
    unlisted: [...seen]
      .filter(([key, count]) => count > (allowed.get(key) ?? 0))
      .map(([key]) => show(key)),
    stale: [...allowed]
      .filter(([key, count]) => (seen.get(key) ?? 0) < count)
      .map(([key]) => show(key)),
  };
}

const surfaceFiles = () =>
  tracked()
    .filter((path) => OLD_SHAPE_SURFACE.test(path) && OLD_SHAPE_TEXT.test(path))
    .filter((path) => existsSync(resolve(repoRoot, path)))
    .map((path) => [path, readFileSync(resolve(repoRoot, path), 'utf8')]);

test('old-shape literals on the agent workflow surface are on the allowlist until the transition removal (P1d 8 RED)', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  assert.deepEqual(
    oldShapeViolations(layout, surfaceFiles()),
    { unlisted: [], stale: [] },
    'P1d 8 RED',
  );
  for (const entry of entriesOf(layout, true))
    assert.equal(entry.transition, layout.binding.transition.removedBy, entry.file);
});

test('an old-shape line on the surface outside the allowlist fails and the same line outside the surface passes (P1d 8 control)', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const literals = oldShapeLiterals(layout);
  assert.equal(literals.length, 6, literals.join(', '));
  for (const literal of literals) {
    const line = `put it below ${literal}umbrella>/`;
    assert.deepEqual(oldShapeViolations(layout, [['docs/development/x.md', line]]).unlisted, [
      `docs/development/x.md: ${line}`,
    ]);
    assert.deepEqual(
      oldShapeViolations(layout, [['apps/backoffice-web/README.md', line]]).unlisted,
      [],
    );
  }
  // An escaped regex holds the literal too; the protected Codex runtime place and the new places are no old shape.
  const escaped = `const x = /${literals[0].replaceAll('/', '\\/').replaceAll('.', '\\.')}/u;`;
  assert.equal(oldShapeViolations(layout, [['scripts/x.mjs', escaped]]).unlisted.length, 1);
  for (const line of [
    `${rootPath(layout, 'codex-hook-state')}/knu-subagent-hooks`,
    `${rootPath(layout, 'state')}/claude-native`,
    `${rootPath(layout, 'plans')}/<umbrella>/<bounded>/work/`,
  ])
    assert.deepEqual(oldShapeViolations(layout, [['AGENTS.md', line]]).unlisted, [], line);
});

test('hook handlers behave the same with a missing or broken manifest', async (t) => {
  const manifestPaths = (root) => MANIFEST_FILES.map((path) => resolve(root, path));
  // The intact copy reads the manifests: a missing file fails before the hook comparison means anything.
  for (const path of manifestPaths(repoRoot)) readFileSync(path);
  const baseline = hookRuns(
    t,
    scriptCopy(t, () => {}),
  );
  assert.equal(baseline[0].status, 0);
  assert.equal(baseline[1].status, 0);
  const missing = scriptCopy(t, (root) => manifestPaths(root).forEach((path) => rmSync(path)));
  const broken = scriptCopy(t, (root) =>
    manifestPaths(root).forEach((path) => writeFileSync(path, '{')),
  );
  assert.deepEqual(hookRuns(t, missing), baseline);
  assert.deepEqual(hookRuns(t, broken), baseline);
  // Without an override paths.mjs never reads the manifest; with one a broken manifest fails closed.
  const paths = await import(resolve(broken, 'scripts/artifacts/paths.mjs'));
  assert.equal(
    paths.resolveArtifactPath('/repo', ['claude-native', 'x'], {}),
    '/repo/.artifacts/state/claude-native/x',
  );
  assert.throws(
    () => paths.resolveArtifactPath('/repo', ['infra'], { KNU_ARTIFACTS_DIR: '/runner/out' }),
    /workspace layout manifest/u,
  );
  // Control: a loader that reads at module load breaks the hooks under the same broken manifest.
  const eager = scriptCopy(t, (root) => {
    manifestPaths(root).forEach((path) => writeFileSync(path, '{'));
    appendFileSync(
      resolve(root, 'scripts/artifacts/workspace-layout.mjs'),
      '\nloadWorkspaceLayout();\n',
    );
  });
  assert.notDeepEqual(hookRuns(t, eager), baseline);
});

test('the layout guide is linked from the manifests and the artifact README', async () => {
  const { loadWorkspaceLayout } = await layoutModule();
  const layout = loadWorkspaceLayout();
  const guide = 'docs/development/agent-workflows/workspace-layout.md';
  assert.equal(layout.core.guide, guide);
  assert.equal(layout.binding.guide, guide);
  const text = readFileSync(resolve(repoRoot, guide), 'utf8');
  for (const path of MANIFEST_FILES) assert.ok(text.includes(path.split('/').at(-1)), path);
  const readme = readFileSync(resolve(repoRoot, '.artifacts/README.md'), 'utf8');
  assert.match(readme, /workspace-layout\.md/u);
  assert.match(readme, /KNU_ARTIFACTS_DIR/u);
});
