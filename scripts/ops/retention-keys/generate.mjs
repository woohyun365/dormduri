#!/usr/bin/env node
// Retention key generation on the Owner's machine (data-retention.md DR-R24).
//
//   node scripts/ops/retention-keys/generate.mjs --out <new directory> [--version <name>] [--hmac-version <name>]
//     [--legacy-version <old symmetric version name> ...]
//
// Writes one X25519 key pair per purpose and one identity HMAC key as 0600 files in a new 0700 directory:
//   api/<ENV NAME>                 the user API secret bundle values (public keys, key versions, HMAC key and version)
//   offline/<PURPOSE>.open-keys.json  the private key entries that open the envelopes (offline copy, backoffice bundle)
// It prints file names and counts only, never a key value. A version name must be new: not a local default and not one
// of the old symmetric version names given with --legacy-version, so an envelope never names two kinds of key.

import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RETENTION_KEY_PURPOSES = Object.freeze([
  'IDENTITY',
  'CHAT_BODY',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'AUTH_SECURITY_RECORD',
]);
const VERSION_PATTERN = /^[A-Za-z0-9._-]{1,64}$/u;
// PKCS#8 DER prefix of an X25519 private key (RFC 8410): the raw 32 bytes follow it.
const X25519_PKCS8_PREFIX_BYTES = 16;
const HMAC_KEY_BYTES = 32;

const publicKeyEnv = (purpose) =>
  purpose === 'IDENTITY'
    ? 'RETENTION_IDENTITY_PUBLIC_KEY_BASE64'
    : `RETENTION_VAULT_${purpose}_PUBLIC_KEY_BASE64`;
const keyVersionEnv = (purpose) =>
  purpose === 'IDENTITY'
    ? 'RETENTION_IDENTITY_KEY_VERSION'
    : `RETENTION_VAULT_${purpose}_KEY_VERSION`;

export function assertNewVersionName(name, legacyVersions = []) {
  if (typeof name !== 'string' || !VERSION_PATTERN.test(name)) {
    throw new Error('version name must be 1-64 characters of A-Z a-z 0-9 . _ -');
  }
  if (name.startsWith('local-')) {
    throw new Error(`version name ${name} is a local default; production refuses local- names`);
  }
  if (legacyVersions.includes(name)) {
    throw new Error(`version name ${name} is an old symmetric version; choose a new name`);
  }
  return name;
}

function rawX25519KeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  return {
    publicKeyBase64: publicKey
      .export({ type: 'spki', format: 'der' })
      .subarray(-32)
      .toString('base64'),
    privateKeyBase64: privateKey
      .export({ type: 'pkcs8', format: 'der' })
      .subarray(X25519_PKCS8_PREFIX_BYTES)
      .toString('base64'),
  };
}

function writeSecretFile(path, text) {
  writeFileSync(path, `${text}\n`, { mode: 0o600, flag: 'wx' });
}

/** Writes the key files and returns the written file names (relative to the output directory). */
export function generateRetentionKeys({ out, version, hmacVersion, legacyVersions = [] }) {
  assertNewVersionName(version, legacyVersions);
  assertNewVersionName(hmacVersion, legacyVersions);
  if (version === hmacVersion) {
    throw new Error('the HMAC key version must differ from the envelope key version');
  }
  const root = resolve(out);
  if (existsSync(root) && readdirSync(root).length > 0) {
    throw new Error('output directory must be new or empty');
  }
  mkdirSync(join(root, 'api'), { recursive: true, mode: 0o700 });
  mkdirSync(join(root, 'offline'), { recursive: true, mode: 0o700 });

  const written = [];
  const put = (relative, text) => {
    writeSecretFile(join(root, relative), text);
    written.push(relative);
  };
  for (const purpose of RETENTION_KEY_PURPOSES) {
    const pair = rawX25519KeyPair();
    put(join('api', publicKeyEnv(purpose)), pair.publicKeyBase64);
    put(join('api', keyVersionEnv(purpose)), version);
    put(
      join('offline', `${purpose}.open-keys.json`),
      JSON.stringify([
        { type: 'x25519', keyVersion: version, privateKeyBase64: pair.privateKeyBase64 },
      ]),
    );
  }
  put(
    join('api', 'RETENTION_IDENTITY_HMAC_KEY_BASE64'),
    randomBytes(HMAC_KEY_BYTES).toString('base64'),
  );
  put(join('api', 'RETENTION_IDENTITY_HMAC_KEY_VERSION'), hmacVersion);
  return written.sort();
}

export function parseArgs(argv) {
  const options = { legacyVersions: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!['--out', '--version', '--hmac-version', '--legacy-version'].includes(flag)) {
      throw new Error(`unknown option ${flag}`);
    }
    if (value === undefined || value.startsWith('--')) throw new Error(`${flag} needs a value`);
    index += 1;
    if (flag === '--out') options.out = value;
    if (flag === '--version') options.version = value;
    if (flag === '--hmac-version') options.hmacVersion = value;
    if (flag === '--legacy-version') options.legacyVersions.push(value);
  }
  if (!options.out) throw new Error('--out <new directory> is required');
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  options.version ??= `x25519-${day}`;
  options.hmacVersion ??= `hmac-${day}`;
  return options;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const written = generateRetentionKeys(options);
    console.log(
      `retention keys written: ${written.length} files (0600) for ${RETENTION_KEY_PURPOSES.length} purposes, key version ${options.version}, HMAC key version ${options.hmacVersion}`,
    );
    for (const name of written) console.log(`  ${name}`);
    console.log(
      'No key value was printed. Move offline/ to the offline copy before installing api/.',
    );
  } catch (error) {
    console.error(`retention keys: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
