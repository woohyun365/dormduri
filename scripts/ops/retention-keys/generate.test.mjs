import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import {
  assertNewVersionName,
  generateRetentionKeys,
  parseArgs,
  RETENTION_KEY_PURPOSES,
} from './generate.mjs';

const script = resolve(process.cwd(), 'scripts/ops/retention-keys/generate.mjs');
const X25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b656e04220420', 'hex');
const read = (root, name) => readFileSync(join(root, name), 'utf8').trim();

function withTemp(run) {
  const root = mkdtempSync(join(tmpdir(), 'retention-keys-'));
  try {
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('writes one key pair per purpose and the HMAC key as 0600 files whose public key opens with the private key', () =>
  withTemp((tmp) => {
    const out = join(tmp, 'keys');
    const written = generateRetentionKeys({ out, version: 'x25519-v2', hmacVersion: 'hmac-v1' });
    assert.equal(written.length, RETENTION_KEY_PURPOSES.length * 3 + 2);
    for (const name of written) {
      assert.equal(statSync(join(out, name)).mode & 0o777, 0o600, name);
    }
    assert.equal(statSync(join(out, 'api')).mode & 0o777, 0o700);
    assert.equal(statSync(join(out, 'offline')).mode & 0o777, 0o700);
    for (const purpose of RETENTION_KEY_PURPOSES) {
      const env = purpose === 'IDENTITY' ? 'RETENTION_IDENTITY' : `RETENTION_VAULT_${purpose}`;
      const publicRaw = Buffer.from(read(out, `api/${env}_PUBLIC_KEY_BASE64`), 'base64');
      assert.equal(publicRaw.length, 32, purpose);
      assert.equal(read(out, `api/${env}_KEY_VERSION`), 'x25519-v2');
      const [entry, ...rest] = JSON.parse(read(out, `offline/${purpose}.open-keys.json`));
      assert.deepEqual(rest, []);
      assert.equal(entry.type, 'x25519');
      assert.equal(entry.keyVersion, 'x25519-v2');
      const privateKey = createPrivateKey({
        key: Buffer.concat([X25519_PKCS8_PREFIX, Buffer.from(entry.privateKeyBase64, 'base64')]),
        format: 'der',
        type: 'pkcs8',
      });
      const derived = createPublicKey(privateKey)
        .export({ type: 'spki', format: 'der' })
        .subarray(-32);
      assert.ok(derived.equals(publicRaw), purpose);
    }
    assert.equal(
      Buffer.from(read(out, 'api/RETENTION_IDENTITY_HMAC_KEY_BASE64'), 'base64').length,
      32,
    );
    assert.equal(read(out, 'api/RETENTION_IDENTITY_HMAC_KEY_VERSION'), 'hmac-v1');
    assert.equal(
      readdirSync(join(out, 'api')).some((name) => /PRIVATE|OPEN/u.test(name)),
      false,
      'the API bundle holds no private key',
    );
  }));

test('the command prints file names and counts but no key value', () =>
  withTemp((tmp) => {
    const out = join(tmp, 'keys');
    const result = spawnSync(process.execPath, [script, '--out', out, '--version', 'x25519-v2'], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    const printed = result.stdout + result.stderr;
    assert.match(printed, /retention keys written: 23 files/u);
    for (const name of readdirSync(join(out, 'api'))) {
      const value = read(out, `api/${name}`);
      if (/KEY_BASE64$/u.test(name)) assert.equal(printed.includes(value), false, name);
    }
    for (const name of readdirSync(join(out, 'offline'))) {
      const [{ privateKeyBase64 }] = JSON.parse(read(out, `offline/${name}`));
      assert.equal(printed.includes(privateKeyBase64), false, name);
    }
  }));

test('version names must be new: no local default, no old symmetric name, no reuse of the HMAC name', () => {
  assert.equal(assertNewVersionName('x25519-v2', ['v1']), 'x25519-v2');
  assert.throws(() => assertNewVersionName('local-v2'), /local default/u);
  assert.throws(() => assertNewVersionName('v1', ['v1']), /old symmetric version/u);
  assert.throws(() => assertNewVersionName('has space'), /1-64 characters/u);
  withTemp((tmp) => {
    assert.throws(
      () => generateRetentionKeys({ out: join(tmp, 'a'), version: 'same', hmacVersion: 'same' }),
      /must differ/u,
    );
    assert.throws(
      () =>
        generateRetentionKeys({
          out: join(tmp, 'b'),
          version: 'prod-v1',
          hmacVersion: 'hmac-v1',
          legacyVersions: ['prod-v1'],
        }),
      /old symmetric version/u,
    );
  });
});

test('an output directory that already holds files is refused and left as it is', () =>
  withTemp((tmp) => {
    writeFileSync(join(tmp, 'existing'), 'x');
    assert.throws(
      () => generateRetentionKeys({ out: tmp, version: 'x25519-v2', hmacVersion: 'hmac-v1' }),
      /new or empty/u,
    );
    assert.deepEqual(readdirSync(tmp), ['existing']);
  }));

test('arguments: --out is required and the default version names carry the date', () => {
  assert.throws(() => parseArgs([]), /--out/u);
  assert.throws(() => parseArgs(['--out']), /needs a value/u);
  assert.throws(() => parseArgs(['--out', 'x', '--bogus', 'y']), /unknown option/u);
  const options = parseArgs(['--out', 'x', '--legacy-version', 'v1', '--legacy-version', 'v0']);
  assert.match(options.version, /^x25519-\d{8}$/u);
  assert.match(options.hmacVersion, /^hmac-\d{8}$/u);
  assert.deepEqual(options.legacyVersions, ['v1', 'v0']);
});
