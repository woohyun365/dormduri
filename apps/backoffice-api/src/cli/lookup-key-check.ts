import { loadBackofficeSettings } from '../platform/config/backoffice-settings.js';
import { runLookupKeyCheck } from '../platform/database/lookup-key-check.js';

/**
 * One-off `lookup-key-check`, run by the backoffice deploy document inside the API container after the rollout:
 *   ./entrypoint.sh node dist/cli/lookup-key-check.js
 * One JSON line with the result, which the document reads for its LOOKUP_KEY line. Exit 1 when the key differs from the
 * user API's or the check could not run.
 */
const { database, codeMail } = loadBackofficeSettings(process.env);
const result = await runLookupKeyCheck(database.runtimeUrl, codeMail.lookupKey);
process.stdout.write(`${JSON.stringify({ event: 'backoffice_lookup_key_check', result })}\n`);
process.exitCode = result === 'match' || result === 'unverified' ? 0 : 1;
