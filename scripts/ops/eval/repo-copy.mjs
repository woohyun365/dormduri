// The repository copy that goes into the eval image (E1 runner goal 3): a clone of the checkout at the base commit
// that keeps no other ref, no reflog and no remote, so a commit after the base (an E3 task's merge commit) is not in
// the copy. The copy keeps one local branch at the base (COPY_BRANCH, Owner 2026-12-06 answer 1).
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, sep } from 'node:path';

import { COPY_BRANCH } from './constants.mjs';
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
