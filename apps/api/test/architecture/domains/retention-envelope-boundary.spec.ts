import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ALL_ENV_KEYS } from '../../../src/config/environment/env-key.registry.js';
import { RETENTION_VAULT_KEY_PURPOSES } from '../../../src/retention/config/retention-keys.js';

const apiRoot = process.cwd();
const apiSourceRoot = join(apiRoot, 'src');
const RETENTION_LIBRARY = '@repo/retention-data-access';
// The library exports that open envelopes or read private keys. The user API image carries them but holds no private
// key; its code calls none of them (data-retention.md DR-R24).
const OPEN_EXPORTS = [
  'openRetentionEnvelope',
  'createRetentionOpenKeyring',
  'parseRetentionOpenKeyEntries',
  'RetentionOpenKeyring',
  'RetentionOpenKeyEntry',
  'RetentionOpenX25519Key',
];

function productionSources() {
  return readdirSync(apiSourceRoot, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts'))
    .map((file) => ({
      path: file.split(sep).join('/'),
      source: readFileSync(join(apiSourceRoot, file), 'utf8'),
    }));
}

function libraryImportNames(source: string) {
  const names: string[] = [];
  const pattern = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'@repo\/retention-data-access'/g;
  for (const match of source.matchAll(pattern)) {
    for (const specifier of match[1]!.split(',')) {
      const name = specifier
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/)[0]!
        .trim();
      if (name) names.push(name);
    }
  }
  return names;
}

function readJson(path: string) {
  return JSON.parse(readFileSync(join(apiRoot, path), 'utf8')) as Record<string, unknown>;
}

const expectedRetentionKeys = [
  'RETENTION_IDENTITY_HMAC_KEY_BASE64',
  'RETENTION_IDENTITY_HMAC_KEY_VERSION',
  'RETENTION_IDENTITY_KEY_VERSION',
  'RETENTION_IDENTITY_PUBLIC_KEY_BASE64',
  ...RETENTION_VAULT_KEY_PURPOSES.flatMap((purpose) => [
    `RETENTION_VAULT_${purpose}_KEY_VERSION`,
    `RETENTION_VAULT_${purpose}_PUBLIC_KEY_BASE64`,
  ]),
].sort();
const keyMaterial = /^RETENTION_(?:IDENTITY|VAULT)_/;
const privateOrSymmetric = /PRIVATE|OPEN_KEY|ENCRYPTION_KEY|DISCLOSURE/;

describe('retention envelope boundary of the user API', () => {
  it('imports no envelope opening or private key reading from the retention library', () => {
    const sources = productionSources();
    const offenders = sources.flatMap(({ path, source }) => [
      ...libraryImportNames(source)
        .filter((name) => OPEN_EXPORTS.includes(name))
        .map((name) => `${path}: ${name}`),
      ...(source.includes(`'${RETENTION_LIBRARY}/`) ? [`${path}: deep import`] : []),
    ]);

    // Positive control: the sealing path does import the library.
    expect(
      sources.some(({ source }) => libraryImportNames(source).includes('sealRetentionEnvelope')),
    ).toBe(true);
    expect(offenders).toEqual([]);
  });

  it('writes no retention access log', () => {
    const writes =
      /retentionAccessLog\s*\.\s*(?:create|createMany|createManyAndReturn|update|updateMany|upsert)\b|INSERT\s+INTO\s+"RetentionAccessLog"/;
    expect(
      productionSources()
        .filter(({ source }) => writes.test(source))
        .map(({ path }) => path),
    ).toEqual([]);
  });

  it('keeps public keys, key versions and the identity HMAC key as the only retention key material', () => {
    const manifest = readJson('docker/env.manifest.json') as { entries: Array<{ key: string }> };
    const secretMount = readJson('docker/secret-mount.contract.json') as {
      requiredFiles: string[];
      optionalFiles: string[];
    };
    const registryKeys = ALL_ENV_KEYS.map(({ key }) => key);
    const manifestKeys = manifest.entries.map(({ key }) => key);
    const mountedKeys = [...secretMount.requiredFiles, ...secretMount.optionalFiles];

    for (const keys of [registryKeys, manifestKeys, mountedKeys]) {
      expect(keys.filter((key) => keyMaterial.test(key)).sort()).toEqual(expectedRetentionKeys);
      expect(
        keys.filter((key) => key.startsWith('RETENTION_') && privateOrSymmetric.test(key)),
      ).toEqual([]);
    }
  });
});
