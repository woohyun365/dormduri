#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));

// No mode runs everything (local `pnpm infra:check`). `--static` runs the infra component tests, the typecheck of their
// TypeScript specs and the static validators (local `pnpm infra:check:static`). `--static-checks` runs the validators
// but not the component tests, the typecheck and the Dockerfile workspace check: in CI those belong to their own Nx
// targets (each infra component project's `ci:test`, the infra project's `ci:typecheck`, each app's `ci:image`), so each
// runs once per CI run.
export const INFRA_CHECK_MODES = Object.freeze(['--static', '--static-checks', '--runtime']);

// The test command a mode runs, as { cwd, command } (cwd repository-relative): every Vitest project of the infra
// components (infra/vitest.config.ts). scripts/ci/lanes/test-ownership.mjs reads it to find which CI target runs a test.
export function infraCheckTestCommand(mode) {
  return mode === undefined || mode === '--static' ? { cwd: 'infra', command: 'vitest run' } : null;
}

// The typecheck of the component contract specs (infra/tsconfig.json), in the modes that run those specs. Vitest strips
// the types, so a type error passes the tests. In CI it is the infra project's `ci:typecheck`.
export function infraCheckTypecheckCommand(mode) {
  return infraCheckTestCommand(mode)
    ? { cwd: 'infra', command: 'tsc -p tsconfig.json --noEmit' }
    : null;
}

function main(mode) {
  if (mode !== undefined && !INFRA_CHECK_MODES.includes(mode)) {
    fail(`Unsupported infrastructure check mode: ${mode}`);
  }

  if (mode !== '--runtime') {
    for (const check of [infraCheckTypecheckCommand(mode), infraCheckTestCommand(mode)]) {
      if (!check) continue;
      const [binary, ...args] = check.command.split(' ');
      run(join(repoRoot, check.cwd, 'node_modules/.bin', binary), args, join(repoRoot, check.cwd));
    }
    run(process.execPath, ['infra/tooling/scripts/check/validate-compose.mjs']);
    run('pnpm', ['infra:env:check']);
    run(process.execPath, ['infra/tooling/scripts/check/validate-shell-db.mjs']);
    run(process.execPath, ['infra/tooling/scripts/check/validate-production-candidates.mjs']);
    run(process.execPath, ['infra/observability/scripts/production/validate-stack.mjs']);
    // Dockerfile workspace COPY and build lines match the Nx project graph (docker-workspace-packages.mjs).
    if (mode !== '--static-checks') {
      run(process.execPath, [
        'infra/tooling/scripts/check/docker-workspace-packages.mjs',
        '--check',
      ]);
    }
  }

  if (mode !== '--static' && mode !== '--static-checks') {
    run(process.execPath, ['infra/tooling/scripts/check/validate-runtime-configs.mjs']);
  }
}

function run(command, args, cwd = repoRoot) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) fail(`${command} ${args.join(' ')} exited with ${result.status}`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv[2]);
}
