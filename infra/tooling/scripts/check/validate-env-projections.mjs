#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { API_TRANSIT, REALTIME_SITE_ORIGIN } from '../../../user-host/scripts/compose-contract.mjs';

const repoRoot = resolve(fileURLToPath(new URL('../../../..', import.meta.url)));
const readRepoFile = (path) => readFileSync(resolve(repoRoot, path), 'utf8');
const manifest = JSON.parse(readRepoFile('apps/api/docker/env.manifest.json'));
const secretMountContract = JSON.parse(readRepoFile('apps/api/docker/secret-mount.contract.json'));
const failures = [];

function parseEnvKeys(path) {
  return new Set(
    readRepoFile(path)
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.match(/^([A-Z][A-Z0-9_]*)=/u)?.[1])
      .filter(Boolean),
  );
}

function missing(left, right) {
  return [...left].filter((key) => !right.has(key)).sort();
}

function reportMissing(label, keys) {
  if (keys.length) failures.push(`${label}: ${keys.join(', ')}`);
}

function reportInventoryDrift(label, expected, actual) {
  reportMissing(`${label} missing`, missing(expected, actual));
  reportMissing(`${label} contains unknown`, missing(actual, expected));
}

for (const path of [
  'infra/user-host/api/.env.api.example',
  'infra/user-host/api/.env.api.lightsail.example',
]) {
  const example = readRepoFile(path);
  if (
    !/^HTTP_TRUST_PROXY_HOPS=0$/mu.test(example) ||
    !example.split(/\r?\n/u).includes(`HTTP_TRUST_PROXY_CIDRS=${API_TRANSIT.ipRange}`) ||
    !/^REALTIME_TRUST_PROXY=true$/mu.test(example)
  ) {
    failures.push(
      `${path} must trust only the ingress range of the API transit, for HTTP and the realtime socket, never a hop count`,
    );
  }
  if (!example.split(/\r?\n/u).includes(`REALTIME_ALLOWED_ORIGINS=${REALTIME_SITE_ORIGIN}`)) {
    failures.push(`${path} must accept realtime sockets only from ${REALTIME_SITE_ORIGIN}`);
  }
}
const entries = Array.isArray(manifest.entries) ? manifest.entries : [];
const entryByKey = new Map(entries.map((entry) => [entry.key, entry]));
const runtimeKeys = new Set(
  entries.filter((entry) => entry.scope === 'runtime').map((entry) => entry.key),
);
const migrationKeys = new Set(
  entries.filter((entry) => entry.scope === 'migration').map((entry) => entry.key),
);
const runtimeExampleKeys = parseEnvKeys('infra/user-host/api/.env.api.example');
const lightsailExampleKeys = parseEnvKeys('infra/user-host/api/.env.api.lightsail.example');
const migrationExampleKeys = parseEnvKeys('infra/user-host/api/.env.api.migration.example');
const startupRequired = new Set(manifest.projections?.containerStartupRequired ?? []);
const migrationRequired = new Set(manifest.projections?.migrationRequired ?? []);

if (manifest.version !== 1) failures.push('manifest version must be 1');
if (entryByKey.size !== entries.length) failures.push('manifest contains duplicate env keys');
reportMissing('runtime example missing startup keys', missing(startupRequired, runtimeExampleKeys));
const runtimeSecretKeys = new Set(
  entries
    .filter((entry) => entry.scope === 'runtime' && entry.secret === true)
    .map((entry) => entry.key),
);
const requiredRuntimeSecretKeys = new Set(
  entries
    .filter(
      (entry) =>
        entry.scope === 'runtime' && entry.secret === true && entry.requiredInProduction === true,
    )
    .map((entry) => entry.key),
);
const mountedFileEntries = Array.isArray(secretMountContract.requiredFiles)
  ? secretMountContract.requiredFiles
  : [];
const mountedFileKeys = new Set(mountedFileEntries);
if (secretMountContract.version !== 1) {
  failures.push('secret mount contract version must be 1');
}
if (!Array.isArray(secretMountContract.requiredFiles)) {
  failures.push('secret mount contract requiredFiles must be an array');
}
if (mountedFileKeys.size !== mountedFileEntries.length) {
  failures.push('secret mount contract contains duplicate required files');
}
if (JSON.stringify(mountedFileEntries) !== JSON.stringify([...mountedFileEntries].sort())) {
  failures.push('secret mount contract requiredFiles must be sorted');
}
reportInventoryDrift('mounted-file inventory', requiredRuntimeSecretKeys, mountedFileKeys);
// 선택 파일(optionalFiles, 없으면 빈 목록)은 production에서 필요하지 않은 runtime secret만 둔다. 묶음 검사는 그 파일이
// 있어도 없어도 받는다(infra/user-host/api/ssm/secret_bundle.py).
const optionalFileEntries = secretMountContract.optionalFiles ?? [];
if (!Array.isArray(optionalFileEntries)) {
  failures.push('secret mount contract optionalFiles must be an array');
} else {
  if (new Set(optionalFileEntries).size !== optionalFileEntries.length) {
    failures.push('secret mount contract contains duplicate optional files');
  }
  if (JSON.stringify(optionalFileEntries) !== JSON.stringify([...optionalFileEntries].sort())) {
    failures.push('secret mount contract optionalFiles must be sorted');
  }
  reportMissing(
    'secret mount contract optional files that are also required',
    optionalFileEntries.filter((key) => mountedFileKeys.has(key)).sort(),
  );
  reportMissing(
    'secret mount contract optional files that are not optional runtime secrets',
    optionalFileEntries
      .filter((key) => !runtimeSecretKeys.has(key) || requiredRuntimeSecretKeys.has(key))
      .sort(),
  );
}
const lightsailRequired = new Set(
  [...startupRequired]
    .filter((key) => !runtimeSecretKeys.has(key))
    .concat('SECRET_MOUNT_DIRECTORY'),
);
reportMissing(
  'Lightsail example missing public startup keys',
  missing(lightsailRequired, lightsailExampleKeys),
);
const lightsailSecretKeys = [...lightsailExampleKeys].filter((key) => runtimeSecretKeys.has(key));
if (lightsailSecretKeys.length) {
  failures.push(`Lightsail example contains secret keys: ${lightsailSecretKeys.sort().join(', ')}`);
}
const lightsailExample = readRepoFile('infra/user-host/api/.env.api.lightsail.example');
if (!/^SECRET_SOURCE=mounted-files$/mu.test(lightsailExample)) {
  failures.push('Lightsail example must select mounted-files');
}
if (/AWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY)=/u.test(lightsailExample)) {
  failures.push('Lightsail example must not contain long-lived AWS access keys');
}
reportMissing(
  'migration example missing deploy keys',
  missing(migrationRequired, migrationExampleKeys),
);
reportMissing(
  'runtime example contains non-runtime keys',
  missing(runtimeExampleKeys, runtimeKeys),
);
reportMissing(
  'migration example contains non-migration keys',
  missing(migrationExampleKeys, migrationKeys),
);

const entrypoint = readRepoFile('apps/api/docker/entrypoint.sh');
const apiDockerfile = readRepoFile('apps/api/docker/Dockerfile');
const apiCompose = readRepoFile('infra/rehearsal/compose.api.yml');
if (!entrypoint.includes('containerStartupRequired') || !entrypoint.includes('env.manifest.json')) {
  failures.push('API entrypoint does not consume the generated runtime projection');
}
if (!apiDockerfile.includes('apps/api/docker/env.manifest.json')) {
  failures.push('API image does not copy the generated env manifest');
}
if (!apiCompose.includes('API_RUNTIME_ENV_FILE')) {
  failures.push('API compose does not expose an explicit runtime env file projection');
}

// Web image build는 Sentry 업로드 secret·조직·project를 받지 않는다(올리기는 CD의 upload job, Phase D8).
const webDockerfile = readRepoFile('apps/web/docker/Dockerfile');
if (webDockerfile.includes('type=secret')) {
  failures.push('Web build must not mount a build secret');
}
if (/^(?:ARG|ENV) SENTRY_(?:AUTH_TOKEN|ORG|PROJECT)\b/mu.test(webDockerfile)) {
  failures.push('Web build must not take the Sentry upload token, organization or project');
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}

console.log(
  `Validated env projections: ${runtimeKeys.size} API runtime, ${migrationKeys.size} migration.`,
);
