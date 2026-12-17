#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));

// The scripts `sh` runs, as paths from the repository root: the shell files of the infra configuration (deploy documents,
// host bundles, DB and observability scripts) and the app image scripts (`apps/<app>/docker/`, entrypoint and healthcheck).
// The component tool scripts under `infra/<component>/scripts/` are bash tools that their own tests and document harnesses
// run with bash, so `sh -n` (dash on Ubuntu runners) is not their syntax check.
export function shellSyntaxTargets(root = repoRoot) {
  const toolScripts = /^infra\/[^/]+\/scripts\//u;
  const infraScripts = collectShellScripts(resolve(root, 'infra'))
    .map((path) => relative(root, path))
    .filter((path) => !toolScripts.test(path));
  const imageScripts = readdirSync(resolve(root, 'apps'), { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(resolve(root, 'apps', entry.name, 'docker')),
    )
    .flatMap((entry) => collectShellScripts(resolve(root, 'apps', entry.name, 'docker')))
    .map((path) => relative(root, path));
  return [...infraScripts, ...imageScripts].sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

function main() {
  const shellScripts = shellSyntaxTargets();
  for (const script of shellScripts) {
    run('sh', ['-n', resolve(repoRoot, script)]);
  }

  const sentinel = 'infra-ci-secret-sentinel';
  const migrationUrl = `postgresql://infra_ci:${sentinel}@db.invalid:5432/dormduri`;
  const dryRuns = [
    {
      path: 'infra/database/bootstrap-roles.sh',
      env: { BOOTSTRAP_DATABASE_URL: migrationUrl },
    },
    {
      path: 'infra/database/migrate-deploy.sh',
      env: { MIGRATION_DATABASE_URL: migrationUrl },
    },
    {
      path: 'infra/database/apply-role-grants.sh',
      env: { MIGRATION_DATABASE_URL: migrationUrl },
    },
    {
      path: 'infra/database/apply-reference-seed.sh',
      env: { MIGRATION_DATABASE_URL: migrationUrl },
    },
    { path: 'infra/database/smoke-role-grants.sh', env: {} },
    { path: 'infra/database/restore-drill-smoke.sh', env: {} },
    {
      path: 'infra/database/check-auth-mail-outbox.sh',
      env: {
        MIGRATION_DATABASE_URL: migrationUrl,
        AUTH_MAIL_OUTBOX_STAGE: 'closed',
        AUTH_MAIL_OUTBOX_CLOSED_SINCE: '2026-01-01T00:00:00Z',
      },
    },
    {
      path: 'infra/database/check-auth-mail-outbox.sh',
      env: { MIGRATION_DATABASE_URL: migrationUrl, AUTH_MAIL_OUTBOX_STAGE: 'open' },
    },
  ];

  for (const dryRun of dryRuns) {
    const result = run('sh', [resolve(repoRoot, dryRun.path), '--dry-run'], dryRun.env, true);
    const output = `${result.stdout}${result.stderr}`;
    if (output.includes(sentinel) || output.includes(migrationUrl)) {
      fail(`${dryRun.path}: dry-run output exposed credential material`);
    }
  }

  console.log(
    `Validated ${shellScripts.length} infrastructure shell scripts and ${dryRuns.length} DB dry-runs.`,
  );
}

function collectShellScripts(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectShellScripts(path);
    return entry.isFile() && entry.name.endsWith('.sh') ? [path] : [];
  });
}

function run(command, args, env = {}, capture = false) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    stdio: capture ? 'pipe' : 'inherit',
  });
  if (result.status !== 0) {
    fail(`${command} ${args.join(' ')} exited with ${result.status}`);
  }
  return result;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
