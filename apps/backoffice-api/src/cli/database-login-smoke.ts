import { runDatabaseLoginSmoke } from '../platform/database/database-login-smoke.js';

/**
 * One-off `database-login-smoke`, run by the backoffice deploy document inside the API container after the rollout:
 *   ./entrypoint.sh node dist/cli/database-login-smoke.js
 * One JSON line per database URL with the env key, the LOGIN user and the failure code. Exit 1 when any check fails.
 */
const results = await runDatabaseLoginSmoke(process.env);
for (const result of results) {
  process.stdout.write(
    `${JSON.stringify({ event: 'backoffice_database_login_smoke', ...result })}\n`,
  );
}
process.exitCode = results.every((result) => result.failure === null) ? 0 : 1;
