// The repository copy that goes into the eval image: a clone of the checkout at the base commit that keeps no other ref,
// no reflog and no remote, so a commit after the base (a task's merge commit) is not in the copy. The copy keeps one
// local branch at the base (COPY_BRANCH).
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';

import { COPY_BRANCH, NODE_PIN_FILES } from './constants.mjs';
import { EvalError } from './files.mjs';

const git = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 1024 * 1024 * 1024,
  }).trim();

export function cloneAtBase({ checkout, baseSha, destination }) {
  if (!/^[0-9a-f]{40}$/u.test(baseSha))
    throw new EvalError('base-sha', 'the base must be a 40-hex commit');
  const parent = realpathSync(dirname(destination));
  const fromCheckout = relative(realpathSync(checkout), parent);
  if (fromCheckout !== '..' && !fromCheckout.startsWith(`..${sep}`) && !isAbsolute(fromCheckout))
    throw new EvalError('copy-location', 'the copy must lie outside the checkout');
  // Through the git transport, not a file copy: a file copy would bring the checkout's kept packs and alternates,
  // whose objects gc does not prune.
  execFileSync('git', ['clone', '--quiet', '--no-local', '--no-checkout', checkout, destination], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  git(destination, 'checkout', '--quiet', '--detach', baseSha);
}

// Removes every ref but HEAD, the remotes and the reflogs, then prunes the objects nothing reaches, and puts the one
// branch at the base.
export function stripHistory({ destination, baseSha }) {
  for (const remote of git(destination, 'remote').split('\n').filter(Boolean))
    git(destination, 'remote', 'remove', remote);
  for (const ref of git(destination, 'for-each-ref', '--format=%(refname)')
    .split('\n')
    .filter(Boolean))
    git(destination, 'update-ref', '--no-deref', '-d', ref);
  git(destination, 'reflog', 'expire', '--expire=now', '--all');
  git(destination, 'gc', '--quiet', '--prune=now');
  git(destination, 'checkout', '--quiet', '-b', COPY_BRANCH, baseSha);
  git(destination, 'reflog', 'expire', '--expire=now', '--all');
  checkCopyHistory({ destination, baseSha });
}

// Every commit object in the copy must be the base or one of its ancestors.
export function checkCopyHistory({ destination, baseSha }) {
  const ancestry = new Set(git(destination, 'rev-list', baseSha).split('\n'));
  const later = git(
    destination,
    'cat-file',
    '--batch-all-objects',
    '--batch-check=%(objecttype) %(objectname)',
  )
    .split('\n')
    .filter((line) => line.startsWith('commit '))
    .map((line) => line.slice('commit '.length))
    .filter((sha) => !ancestry.has(sha));
  if (later.length)
    throw new EvalError(
      'copy-history',
      `the copy still holds ${later.length} commit(s) after the base`,
    );
}

export function prepareRepositoryCopy({ checkout, baseSha, destination }) {
  cloneAtBase({ checkout, baseSha, destination });
  stripHistory({ destination, baseSha });
}

const PIN_LINE = /^\s*ARG\s+NODE_IMAGE=(.*)$/u;
// The pin value form; schemas/build.schema.json repeats it (without the version group) and a test binds the two.
export const PIN_VALUE = /^node:([0-9]+\.[0-9]+\.[0-9]+)-[a-z0-9][a-z0-9.-]*@sha256:[0-9a-f]{64}$/u;

// A regular file of the copy (a link is not followed: its target may lie outside the copy), or null.
const copyFile = (copy, path) => {
  try {
    return lstatSync(join(copy, path)).isFile() ? readFileSync(join(copy, path), 'utf8') : null;
  } catch {
    return null;
  }
};

// The Node image the base pins: the one `ARG NODE_IMAGE=` line of the first NODE_PIN_FILES place the copy has, whose
// value is node:<version>-<variant>@sha256:<64 hex> with the copy's .node-version as <version>.
export function readNodePin(copy) {
  const path = NODE_PIN_FILES.find((place) => copyFile(copy, place) !== null);
  if (!path)
    throw new EvalError('node-pin-file', `the copy has none of ${NODE_PIN_FILES.join(', ')}`);
  const lines = copyFile(copy, path)
    .split(/\r?\n/u)
    .map((line) => PIN_LINE.exec(line))
    .filter(Boolean);
  if (lines.length !== 1)
    throw new EvalError('node-pin-lines', `${path} has ${lines.length} ARG NODE_IMAGE= lines`);
  const value = lines[0][1];
  const version = PIN_VALUE.exec(value)?.[1];
  if (!version)
    throw new EvalError(
      'node-pin-form',
      `${path}: NODE_IMAGE is not node:<version>-<variant>@sha256:<64 hex>`,
    );
  const nodeVersion = copyFile(copy, '.node-version')?.trim();
  if (version !== nodeVersion)
    throw new EvalError(
      'node-pin-version',
      `${path}: Node ${version} is not the copy's .node-version ${nodeVersion ?? '(none)'}`,
    );
  return { path, value };
}
