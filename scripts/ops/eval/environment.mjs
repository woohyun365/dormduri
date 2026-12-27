// Host-side boundaries of the eval runner: the key env file and the --output directory.
// An error names the rule, never the file content, so the key value cannot reach a screen or a log.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { resolveArtifactsDirectory } from '../../artifacts/paths.mjs';
import { planUnitRule, unitWorkDirectory } from '../../artifacts/workspace-layout.mjs';
import { KEY_VARIABLE } from './constants.mjs';
import { EvalError } from './files.mjs';

// A relative path that is '..' or starts with '../' leaves the parent; a name such as '..env' does not.
const inside = (parent, child) => {
  const path = relative(parent, child);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
};

// The env file lies outside the checkout, has mode 600 and holds one line `ANTHROPIC_API_KEY=<value>`.
export function readEnvFile(path, { checkout }) {
  let real;
  let mode;
  let text;
  try {
    real = realpathSync(path);
    mode = statSync(real).mode & 0o777;
    text = readFileSync(real, 'utf8');
  } catch (error) {
    throw new EvalError('env-file-unreadable', `the env file is not readable (${error.code})`);
  }
  if (inside(realpathSync(checkout), real))
    throw new EvalError('env-file-location', 'the env file must lie outside the checkout');
  if (mode !== 0o600) throw new EvalError('env-file-mode', 'the env file mode must be 600');
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n');
  const prefix = `${KEY_VARIABLE}=`;
  if (lines.length !== 1 || !lines[0].startsWith(prefix) || /[\r\n]/u.test(lines[0]))
    throw new EvalError('env-file-shape', `the env file must hold one line ${prefix}<value>`);
  return { key: lines[0].slice(prefix.length) };
}

// Whether a path lies below the work directory of a plan unit that has its plan (the evidence place of the workspace
// layout), judged by the path as written: links are not followed.
function inUnitWork(path, repoRoot) {
  const inRepository = relative(resolve(repoRoot), path).split(sep).join('/');
  const work = unitWorkDirectory(inRepository);
  return (
    work !== null &&
    work !== inRepository &&
    existsSync(join(repoRoot, dirname(work), planUnitRule().planFile))
  );
}

// --output is required and has no default. Outside the repository it is accepted (tests and temporary output); inside,
// only below a plan unit's work directory or under an ignored root of the workspace layout manifest, and never on a
// tracked path (the KNU_ARTIFACTS_DIR override rule of scripts/artifacts/paths.mjs).
export function resolveOutput(output, { repoRoot }) {
  if (typeof output !== 'string' || output.trim() === '')
    throw new EvalError('output-required', '--output is required and has no default');
  const absolute = resolve(output.trim());
  try {
    if (inUnitWork(absolute, repoRoot)) return absolute;
    return resolveArtifactsDirectory(repoRoot, { KNU_ARTIFACTS_DIR: absolute });
  } catch (error) {
    throw new EvalError(
      'output-location',
      error.message.replace(
        'KNU_ARTIFACTS_DIR must point',
        '--output must point below the work directory of a plan unit that has its plan.md,',
      ),
    );
  }
}
