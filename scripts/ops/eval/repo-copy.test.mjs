import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { COPY_BRANCH } from './constants.mjs';
import { createBaseRepository, git } from './fixtures/local-backend.mjs';
import { checkCopyHistory, cloneAtBase, prepareRepositoryCopy } from './repo-copy.mjs';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), 'eval-copy-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, repository: createBaseRepository(root) };
}

const visible = (repo, sha) =>
  spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: repo }).status === 0;

test('the copy hides every commit after the base and keeps no remote', (t) => {
  const { root, repository } = setup(t);
  const copy = join(root, 'copy');
  prepareRepositoryCopy({
    checkout: repository.checkout,
    baseSha: repository.baseSha,
    destination: copy,
  });
  assert.equal(visible(copy, repository.baseSha), true);
  assert.equal(visible(copy, repository.mergeSha), false, 'the task merge commit is gone');
  assert.equal(git(copy, 'remote'), '');
  assert.equal(
    git(copy, 'for-each-ref', '--format=%(refname) %(objectname)'),
    `refs/heads/${COPY_BRANCH} ${repository.baseSha}`,
  );
  assert.equal(git(copy, 'symbolic-ref', 'HEAD'), `refs/heads/${COPY_BRANCH}`);
  assert.equal(git(copy, 'log', '--all', '--reflog', '--format=%H'), repository.baseSha);
});

// A pack the checkout keeps (`.keep`) survives gc; the copy must still not hold the later commit's objects.
test('the copy holds no object of a later commit even when the checkout keeps its pack', (t) => {
  const { root, repository } = setup(t);
  git(repository.checkout, 'repack', '-a', '-d', '-q');
  const packs = join(repository.checkout, '.git', 'objects', 'pack');
  for (const name of readdirSync(packs).filter((file) => file.endsWith('.pack')))
    writeFileSync(join(packs, name.replace(/\.pack$/u, '.keep')), '');
  const copy = join(root, 'copy');
  prepareRepositoryCopy({
    checkout: repository.checkout,
    baseSha: repository.baseSha,
    destination: copy,
  });
  assert.equal(visible(copy, repository.mergeSha), false);
  const objects = git(copy, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)');
  assert.equal(objects.split('\n').includes(repository.mergeSha), false);
});

// The repository guidance forbids implementing on an integration branch, so a copy branch named main or dev would
// send a workflow arm to branch off first and change the trial.
test('the copy branch is not an integration branch', () => {
  assert.equal(COPY_BRANCH, 'eval-base');
  assert.ok(!['main', 'dev'].includes(COPY_BRANCH));
});

test('a copy without the removal steps still shows the later commit and the remote', (t) => {
  const { root, repository } = setup(t);
  const copy = join(root, 'copy');
  cloneAtBase({ checkout: repository.checkout, baseSha: repository.baseSha, destination: copy });
  assert.equal(visible(copy, repository.mergeSha), true);
  assert.equal(git(copy, 'remote'), 'origin');
  // The history check refuses that copy.
  assert.throws(() => checkCopyHistory({ destination: copy, baseSha: repository.baseSha }), {
    code: 'copy-history',
  });
});

test('a copy inside the checkout is refused', (t) => {
  const { repository } = setup(t);
  assert.throws(
    () =>
      prepareRepositoryCopy({
        checkout: repository.checkout,
        baseSha: repository.baseSha,
        destination: join(repository.checkout, 'copy'),
      }),
    { code: 'copy-location' },
  );
  // A copy deeper inside the checkout, whose parent is not the checkout root itself.
  mkdirSync(join(repository.checkout, 'nested'));
  assert.throws(
    () =>
      prepareRepositoryCopy({
        checkout: repository.checkout,
        baseSha: repository.baseSha,
        destination: join(repository.checkout, 'nested', 'copy'),
      }),
    { code: 'copy-location' },
  );
  // A directory whose name starts with '..' is still inside the checkout.
  mkdirSync(join(repository.checkout, '..x'));
  assert.throws(
    () =>
      prepareRepositoryCopy({
        checkout: repository.checkout,
        baseSha: repository.baseSha,
        destination: join(repository.checkout, '..x', 'copy'),
      }),
    { code: 'copy-location' },
  );
});
