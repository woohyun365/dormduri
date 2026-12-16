#!/usr/bin/env sh
set -eu

contract_path="${API_SECRET_MOUNT_CONTRACT:-$(dirname "$0")/../../../apps/api/docker/secret-mount.contract.json}"
bundle_directory="${1:?bundle directory is required}"

node - "$contract_path" "$bundle_directory" <<'NODE'
const { lstatSync, readFileSync, readdirSync } = require('node:fs');
const { resolve } = require('node:path');

const [contractPath, bundleDirectory] = process.argv.slice(2);
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
// 필수 파일은 모두 있어야 하고 선택 파일(optionalFiles, 없으면 빈 목록)은 있어도 없어도 되며 그 밖의 파일은 거부한다.
const required = new Set(contract.requiredFiles);
const allowed = new Set([...contract.requiredFiles, ...(contract.optionalFiles ?? [])]);
const actual = readdirSync(bundleDirectory).sort();
if ([...required].some((name) => !actual.includes(name)) || actual.some((name) => !allowed.has(name))) {
  throw new Error('secret bundle inventory mismatch');
}

for (const name of actual) {
  const path = resolve(bundleDirectory, name);
  const metadata = lstatSync(path);
  if (!metadata.isFile() || metadata.isSymbolicLink()) throw new Error('unsafe secret bundle file');
  if (metadata.size < 1 || metadata.size > contract.maximumFileBytes) {
    throw new Error('invalid secret bundle file size');
  }
  const mode = (metadata.mode & 0o777).toString(8).padStart(4, '0');
  if (!contract.allowedFileModes.includes(mode)) throw new Error('invalid secret bundle file mode');
  if (readFileSync(path, 'utf8').trim().length === 0) throw new Error('blank secret bundle file');
}
NODE

printf '%s\n' 'secret bundle verified'
