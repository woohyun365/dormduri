#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { discoverScriptTests } from '../../ci/lanes/repo-policy-test-files.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

// No mode runs everything (local `pnpm infra:check`). `--static` runs the infra and observability script tests and the
// static validators (local `pnpm infra:check:static`). `--static-checks` runs the validators but not the script tests
// and the Dockerfile workspace check: in CI those belong to their own Nx targets (the scripts/infra and
// scripts/observability projects' `ci:test`, the e2e project's `ci:docker-workspace`), so each runs once per CI run.
export const INFRA_CHECK_MODES = Object.freeze(['--static', '--static-checks', '--runtime']);

// The script tests a mode runs (scripts/ci/lanes/test-ownership.mjs reads it to find which CI target runs a test).
export function infraCheckTestFiles(root, mode) {
  return mode === undefined || mode === '--static'
    ? discoverScriptTests(root, ['scripts/infra', 'scripts/observability'])
    : [];
}

function main(mode) {
  if (mode !== undefined && !INFRA_CHECK_MODES.includes(mode)) {
    fail(`Unsupported infrastructure check mode: ${mode}`);
  }

  if (mode !== '--runtime') {
    const testFiles = infraCheckTestFiles(repoRoot, mode);
    if (testFiles.length > 0) run(process.execPath, ['--test', ...testFiles]);
    run(process.execPath, ['scripts/infra/check/validate-compose.mjs']);
    run('pnpm', ['infra:env:check']);
    run(process.execPath, ['scripts/infra/check/validate-shell-db.mjs']);
    run(process.execPath, ['scripts/infra/check/validate-production-candidates.mjs']);
    run(process.execPath, ['scripts/observability/production/validate-stack.mjs']);
    // Dockerfile workspace COPY and build lines match the Nx project graph (docker-workspace-packages.mjs).
    if (mode !== '--static-checks') {
      run(process.execPath, ['scripts/infra/check/docker-workspace-packages.mjs', '--check']);
    }
  }

  if (mode !== '--static' && mode !== '--static-checks') {
    run(process.execPath, ['scripts/infra/check/validate-runtime-configs.mjs']);
  }
}

function run(command, args) {
  const result = spawnSync(command, args, { cwd: repoRoot, stdio: 'inherit' });
  if (result.status !== 0) fail(`${command} ${args.join(' ')} exited with ${result.status}`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
