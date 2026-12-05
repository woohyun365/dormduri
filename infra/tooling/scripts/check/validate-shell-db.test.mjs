import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import { shellSyntaxTargets } from './validate-shell-db.mjs';

const repoRoot = resolve(import.meta.dirname, '../../../..');

test('the sh syntax check reads the infra configuration scripts and the app image scripts, not the bash component tools', () => {
  const targets = shellSyntaxTargets(repoRoot);
  // The app image scripts (apps/<app>/docker/) are run by sh in the image, like the infra configuration scripts.
  for (const path of [
    'apps/api/docker/entrypoint.sh',
    'apps/api/docker/healthcheck.sh',
    'apps/api/docker/migrate-entrypoint.sh',
    'apps/backoffice-api/docker/entrypoint.sh',
    'infra/database/migrate-deploy.sh',
    'infra/user-host/api/ssm/deploy-api.sh',
  ]) {
    assert.ok(targets.includes(path), `${path} is a sh syntax target`);
  }
  // Component tool scripts are bash; their own tests and document harnesses run them with bash.
  assert.deepEqual(
    targets.filter((path) => /^infra\/[^/]+\/scripts\//u.test(path)),
    [],
  );
});

// Ubuntu runners resolve `sh` to dash and macOS to bash, so the same targets are parsed with dash wherever it exists.
test.runIf(existsSync('/bin/dash'))('every sh syntax target parses with dash', () => {
  const failures = shellSyntaxTargets(repoRoot).flatMap((path) => {
    const result = spawnSync('/bin/dash', ['-n', resolve(repoRoot, path)], { encoding: 'utf8' });
    return result.status === 0 ? [] : [`${path}: ${result.stderr.trim()}`];
  });
  assert.deepEqual(failures, []);
});
