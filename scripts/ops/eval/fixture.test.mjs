import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { FIXTURE, createBaseRepository, git } from './fixtures/local-backend.mjs';

test('the synthetic task hidden test fails on the base and passes on the reference solution', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'eval-fixture-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { checkout, baseSha, mergeSha } = createBaseRepository(root);
  const hidden = () => {
    cpSync(join(FIXTURE, 'hidden-check.mjs'), join(checkout, 'hidden-check.mjs'));
    const run = spawnSync(process.execPath, ['hidden-check.mjs'], {
      cwd: checkout,
      encoding: 'utf8',
    });
    rmSync(join(checkout, 'hidden-check.mjs'));
    return run.status;
  };
  git(checkout, 'checkout', '--quiet', baseSha);
  assert.notEqual(hidden(), 0);
  git(checkout, 'checkout', '--quiet', mergeSha);
  assert.equal(hidden(), 0);
});
