import { existsSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { loadWorkspaceLayout, locationModelPath } from './workspace-layout.mjs';

export const DEFAULT_ARTIFACTS_DIRECTORY = '.artifacts/tools';
// Host runtime records: the manifest state root and the tool kinds that name it as root. A hook passes `{}` and never
// reads the manifest, so these are constants that a test compares with the manifest.
export const STATE_DIRECTORY = '.artifacts/state';
export const STATE_KINDS = Object.freeze([
  'claude-native',
  'claude-review-packets',
  'codex-native',
  'edit-sensors',
]);

// Child rules of roots that never receive script output: Markdown plans, plan units and host runtime kinds.
const NOT_OVERRIDE_CHILDREN = ['markdown-only', 'plan-units', 'state-kinds'];

// Ignored roots that may hold an override: not a root whose tracked files .gitignore alone lists, and not a root of
// plans or runtime records, because the override receives script output.
function overrideRoots(layout) {
  return layout.roots.filter(
    (root) =>
      root.tracking === 'ignored' &&
      !root.trackedFilesOwner &&
      !NOT_OVERRIDE_CHILDREN.includes(root.children),
  );
}

// The workspace layout manifest is read only here, under an override. Callers that pass `{}` (host runtime hooks)
// never reach it.
function overrideDirectory(repoRoot, configuredDirectory) {
  const layout = loadWorkspaceLayout();
  const directory = resolve(repoRoot, configuredDirectory);
  const inside = relative(resolve(repoRoot), directory);
  if (inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return directory;
  const path = inside.split(sep).join('/');
  const roots = overrideRoots(layout);
  const parents = roots.filter((root) => path.startsWith(`${root.path}/`));
  const tracked = parents.some((root) =>
    root.trackedFiles?.some(
      (file) => path === `${root.path}/${file}` || path.startsWith(`${root.path}/${file}/`),
    ),
  );
  // A root that is no override target stays one below an override root too (the state root below .artifacts).
  const closed = layout.roots.some(
    (root) =>
      root.tracking === 'ignored' &&
      !roots.includes(root) &&
      (path === root.path || path.startsWith(`${root.path}/`)),
  );
  if (!parents.length || tracked || closed)
    throw new Error(
      `KNU_ARTIFACTS_DIR must point outside the repository or under an ignored workspace root ` +
        `(${roots.map((root) => `${root.path}/`).join(', ')}): ${configuredDirectory}`,
    );
  return directory;
}

export function resolveArtifactsDirectory(repoRoot, environment = process.env) {
  const configuredDirectory = environment.KNU_ARTIFACTS_DIR?.trim();
  return configuredDirectory
    ? overrideDirectory(repoRoot, configuredDirectory)
    : resolve(repoRoot, DEFAULT_ARTIFACTS_DIRECTORY);
}

// Host runtime kinds resolve below the state root of the checkout, under an override too (manifest `overridable:
// false`); every other kind below the tool output directory or the override.
export function resolveArtifactPath(repoRoot, segments, environment = process.env) {
  if (STATE_KINDS.includes(segments[0])) return resolve(repoRoot, STATE_DIRECTORY, ...segments);
  const overridden =
    environment.KNU_ARTIFACTS_DIR?.trim() &&
    loadWorkspaceLayout().toolKinds.get(segments[0])?.overridable !== false;
  return resolve(
    overridden
      ? resolveArtifactsDirectory(repoRoot, environment)
      : resolve(repoRoot, DEFAULT_ARTIFACTS_DIRECTORY),
    ...segments,
  );
}

// Transition (removed with the manifest transition entry): a recorded evidence path (an adjudication record or a result
// it names) as a reader opens it. The path itself while its file is there; else the repository-relative place the
// location model moved it to when a file is there; else the path itself, which the reader refuses as before. The
// manifest is read only for a path whose file is gone.
export function readableEvidencePath(root, path) {
  if (typeof path !== 'string' || !path || existsSync(resolve(root, path))) return path;
  const inside = relative(resolve(root), resolve(root, path));
  if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside))
    return path;
  const moved = locationModelPath(inside.split(sep).join('/'));
  return moved !== null && existsSync(resolve(root, moved)) ? moved : path;
}
