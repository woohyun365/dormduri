import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  DEFAULT_ARTIFACTS_DIRECTORY,
  resolveArtifactPath,
  resolveArtifactsDirectory,
} from './paths.mjs';
import { loadWorkspaceLayout } from './workspace-layout.mjs';

const repoRoot = '/workspace/dormduri';

test('repository tools default to the tool output area of the local artifact directory', () => {
  assert.equal(DEFAULT_ARTIFACTS_DIRECTORY, '.artifacts/tools');
  assert.equal(resolveArtifactsDirectory(repoRoot, {}), resolve(repoRoot, '.artifacts/tools'));
  assert.equal(
    resolveArtifactPath(repoRoot, ['infra', 'runtime-configs.json'], {}),
    resolve(repoRoot, '.artifacts/tools/infra/runtime-configs.json'),
  );
});

test('CI can redirect generated evidence outside the checkout', () => {
  const environment = { KNU_ARTIFACTS_DIR: '/runner/temp/dormduri-artifacts' };
  assert.equal(
    resolveArtifactPath(repoRoot, ['infra', 'inspection.json'], environment),
    '/runner/temp/dormduri-artifacts/infra/inspection.json',
  );
});

test('an override inside the checkout must stay under an ignored workspace root', () => {
  for (const directory of [
    '.artifacts/tools/ci-run',
    '.artifacts/plans/x/y/out',
    '.local-docs/out',
  ])
    assert.equal(
      resolveArtifactPath(repoRoot, ['infra', 'a.json'], { KNU_ARTIFACTS_DIR: directory }),
      resolve(repoRoot, directory, 'infra/a.json'),
      directory,
    );
  assert.equal(
    resolveArtifactPath(repoRoot, ['infra'], { KNU_ARTIFACTS_DIR: '../outside' }),
    resolve(repoRoot, '../outside/infra'),
  );
  // A tracked path, the checkout root, a tracked exception inside an ignored root and the root itself.
  for (const directory of [
    'scripts/out',
    'docs',
    '.',
    `${repoRoot}/apps`,
    '.artifacts/README.md',
    '.artifacts',
  ])
    assert.throws(
      () => resolveArtifactPath(repoRoot, ['infra'], { KNU_ARTIFACTS_DIR: directory }),
      /KNU_ARTIFACTS_DIR must point outside the repository or under an ignored workspace root/u,
      directory,
    );
  // Ignored roots that are not override targets: the plan unit root, the runtime state root and a root whose tracked
  // files only .gitignore lists.
  const excluded = loadWorkspaceLayout().roots.filter(
    (root) =>
      root.tracking === 'ignored' &&
      (['markdown-only', 'plan-units', 'state-kinds'].includes(root.children) ||
        root.trackedFilesOwner),
  );
  assert.deepEqual(excluded.map((root) => root.id).sort(), ['claude-local', 'plans', 'state']);
  for (const { path } of excluded)
    assert.throws(
      () => resolveArtifactPath(repoRoot, ['infra'], { KNU_ARTIFACTS_DIR: `${path}/out` }),
      /KNU_ARTIFACTS_DIR must point outside the repository or under an ignored workspace root/u,
      path,
    );
});

test('host runtime kinds keep their checkout location under an override', () => {
  const environment = { KNU_ARTIFACTS_DIR: '/runner/temp/dormduri-artifacts' };
  for (const kind of ['claude-native', 'claude-review-packets', 'codex-native'])
    assert.equal(
      resolveArtifactPath(repoRoot, [kind, 'record.json'], environment),
      resolve(repoRoot, '.artifacts/state', kind, 'record.json'),
      kind,
    );
  assert.equal(
    resolveArtifactPath(repoRoot, ['stress', 'report.json'], environment),
    '/runner/temp/dormduri-artifacts/stress/report.json',
  );
});

// Host runtime records live in the manifest state root, one directory per runtime kind; repository tool output stays
// below tools/<kind>/. A hook passes `{}` and never reads the manifest, so paths.mjs holds the state root and its kinds
// as constants that this test binds to the manifest.
const RUNTIME_KINDS = ['claude-native', 'claude-review-packets', 'codex-native', 'edit-sensors'];

test('host runtime kinds resolve below the state root and repository tools below tools/<kind>/', async () => {
  const paths = await import('./paths.mjs');
  const layout = loadWorkspaceLayout();
  const state = layout.roots.find((root) => root.id === 'state').path;
  assert.deepEqual(
    { directory: paths.STATE_DIRECTORY, kinds: paths.STATE_KINDS },
    {
      directory: state,
      kinds: [...layout.toolKinds.values()]
        .filter((kind) => kind.root === 'state')
        .map((kind) => kind.name),
    },
  );
  for (const environment of [{}, { KNU_ARTIFACTS_DIR: '/runner/temp/dormduri-artifacts' }])
    for (const kind of RUNTIME_KINDS)
      assert.equal(
        resolveArtifactPath(repoRoot, [kind, 'a', 'record.json'], environment),
        resolve(repoRoot, '.artifacts/state', kind, 'a/record.json'),
        `${kind} ${JSON.stringify(environment)}`,
      );
  for (const kind of ['evidence-selector', 'plan-impact'])
    assert.equal(
      resolveArtifactPath(repoRoot, [kind, 'x.json'], {}),
      resolve(repoRoot, '.artifacts/tools', kind, 'x.json'),
      kind,
    );
});

// A recorded evidence path as a reader opens it (P1d mutation sweep: readableEvidencePath guards). A value that is no
// path comes back unchanged for the reader to refuse as before; the new place is read only when the old file is gone.
test('a recorded evidence path is read at the location model place only when its file is gone and that place holds it', async (t) => {
  const { readableEvidencePath } = await import('./paths.mjs');
  const root = mkdtempSync(resolve(tmpdir(), 'knu-readable-evidence-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path) => {
    mkdirSync(resolve(root, path, '..'), { recursive: true });
    writeFileSync(resolve(root, path), '{}');
  };
  for (const value of [42, { path: 'x' }, null, undefined, ''])
    assert.equal(readableEvidencePath(root, value), value, String(value));
  // Root paths come from the manifest, so no old-shape literal is written here.
  const layout = loadWorkspaceLayout();
  const rootOf = (id) => layout.roots.find((entry) => entry.id === id).path;
  const old = `${rootOf('tools')}/claude-native/a/result.json`;
  const moved = `${rootOf('state')}/claude-native/a/result.json`;
  assert.equal(readableEvidencePath(root, old), old, 'neither place holds it');
  put(moved);
  assert.equal(
    readableEvidencePath(root, old),
    moved,
    'the old file is gone and the new place holds it',
  );
  put(old);
  assert.equal(readableEvidencePath(root, old), old, 'the old file is there');
  assert.equal(readableEvidencePath(root, `../outside/${old}`), `../outside/${old}`);
});
