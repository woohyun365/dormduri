import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import {
  INTEGRATION_SHARD_DURATIONS_PATH,
  buildIntegrationShardDurations,
  staleIntegrationShardEntries,
} from './integration-shard-sequencer.js';

// Usage: pnpm --dir apps/api test:integration:durations -- <shard job log>...
// Each log is `gh run view --job <API integration shard job id> --log` of a CI run; give the logs of every shard of a run.
const apiRoot = resolve(import.meta.dirname, '../..');
const logPaths = process.argv.slice(2).filter((argument) => argument !== '--');
// pnpm runs the script in apps/api and keeps the directory it was called from in INIT_CWD, so a relative log path is read
// from where the command was typed.
const callerDirectory = process.env.INIT_CWD ?? process.cwd();

if (logPaths.length === 0) {
  console.error('Give the CI API integration shard job logs to read.');
  process.exit(1);
}

function integrationSpecPaths(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return integrationSpecPaths(path);
    const apiPath = relative(apiRoot, path).split(sep).join('/');
    return entry.isFile() && apiPath.endsWith('.integration.spec.ts') ? [apiPath] : [];
  });
}

const specPaths = integrationSpecPaths(join(apiRoot, 'test', 'integration'));
const measured = buildIntegrationShardDurations(
  logPaths.map((path) => readFileSync(resolve(callerDirectory, path), 'utf8')),
);
const removed = staleIntegrationShardEntries(measured, specPaths);
const durations = Object.fromEntries(
  Object.entries(measured).filter(([path]) => !removed.includes(path)),
);
const unlisted = specPaths.filter((path) => !Object.hasOwn(durations, path)).sort();

if (Object.keys(durations).length === 0) {
  console.error('No passed integration file lines were found in the given logs.');
  process.exit(1);
}

writeFileSync(
  join(apiRoot, INTEGRATION_SHARD_DURATIONS_PATH),
  `${JSON.stringify(durations, null, 2)}\n`,
);
console.log(
  `Wrote ${Object.keys(durations).length} file durations to ${INTEGRATION_SHARD_DURATIONS_PATH}.`,
);
for (const path of removed) console.log(`Skipped a removed spec: ${path}`);
for (const path of unlisted)
  console.log(`Not in the logs, left to the default assignment: ${path}`);
