import assert from 'node:assert/strict';
import { createHash, createHmac, X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';

import { parseRunEnvironment } from './run-context.mjs';
import { createRunInputs, scramVerifier, SERVING_NAMES, writeCertificate } from './run-inputs.mjs';

const contract = JSON.parse(
  readFileSync(
    new URL('../../../apps/api/docker/secret-mount.contract.json', import.meta.url),
    'utf8',
  ),
);
const MASTER = { username: 'dormduri_master', password: 'p@ss/w:rd?#%' };
const create = () =>
  createRunInputs({
    runId: 'run001',
    databaseHost: 'db.example.invalid',
    master: MASTER,
    now: new Date('2026-12-21T00:00:00Z'),
  });

test('the runtime bundle has exactly the files the API requires', () => {
  const runtime = JSON.parse(create()['reference/runtime.json']);
  assert.deepEqual(Object.keys(runtime).sort(), [...contract.requiredFiles].sort());
  assert.equal(
    Object.values(runtime).every((value) => typeof value === 'string' && value.length > 0),
    true,
  );
  // 운영 secret과 달리 Sentry DSN을 만들지 않는다.
  assert.equal(Object.hasOwn(runtime, 'SENTRY_DSN'), false);
});

test('database URLs keep the verified TLS forms and escape the master password', () => {
  const files = create();
  const runtime = JSON.parse(files['reference/runtime.json']);
  for (const value of [
    runtime.DATABASE_URL,
    runtime.RETENTION_WORKER_DATABASE_URL,
    files['reference/seed-url'],
  ])
    assert.match(
      value,
      /\?sslmode=verify-full&sslrootcert=\/etc\/dormduri\/rds-ca\/root\.pem\n?$/u,
    );
  assert.match(
    JSON.parse(files['reference/migration.json']).MIGRATION_DATABASE_URL,
    /\?sslmode=require&sslcert=\/etc\/dormduri\/rds-ca\/root\.pem&sslaccept=strict$/u,
  );
  const master = new URL(files['reference/master-url'].trim());
  assert.equal(decodeURIComponent(master.password), MASTER.password);
});

test('SQL files carry verifiers, never a password', () => {
  const files = create();
  const runtime = JSON.parse(files['reference/runtime.json']);
  const sql = files['reference/passwords.sql'] + files['reference/sampler.sql'];
  assert.equal(sql.match(/PASSWORD 'SCRAM-SHA-256\$/gu).length, 4);
  for (const secret of [
    new URL(runtime.DATABASE_URL).password,
    files['sampler-password'].trim(),
    MASTER.password,
  ])
    assert.equal(sql.includes(secret), false);
});

test('each run makes new secrets', () => {
  const [first, second] = [create(), create()];
  for (const path of [
    'reference/runtime.json',
    'reference/mail-sink/token',
    'reference/ses-credentials.json',
    'sampler-password',
  ])
    assert.notEqual(first[path], second[path], path);
});

test('the fake SES credential matches the mail sink and outlives the run', () => {
  const files = create();
  const credential = JSON.parse(files['reference/ses-credentials.json']);
  assert.equal(`${credential.AccessKeyId}\n`, files['reference/mail-sink/access-key-id']);
  assert.equal(credential.Expiration, '2026-12-24T00:00:00.000Z');
  assert.equal(/^A(?:KIA|SIA)/u.test(credential.AccessKeyId), false);
});

test('the verifier is the one RFC 7677 defines', () => {
  // RFC 7677 3절의 예시 대화. verifier의 두 key로 client proof와 server signature가 맞아야 한다.
  const verifier = scramVerifier('pencil', Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64'));
  const [, stored, server] = /\$([^:$]+):([^:$]+)$/u
    .exec(verifier)
    .map((part) => Buffer.from(part, 'base64'));
  const nonce = 'rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0';
  const message = `n=user,r=rOprNGfwEbeRWgbNEkqO,r=${nonce},s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096,c=biws,r=${nonce}`;
  const sign = (key) => createHmac('sha256', key).update(message).digest();
  assert.equal(sign(server).toString('base64'), '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=');
  const proof = Buffer.from('dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=', 'base64');
  const clientKey = proof.map((byte, index) => byte ^ sign(stored)[index]);
  assert.deepEqual(createHash('sha256').update(clientKey).digest(), stored);
});

test('the certificate covers the serving names for a few days only', () => {
  const root = mkdtempSync(join(tmpdir(), 'dormduri-load-test-'));
  try {
    writeCertificate(root);
    const certificate = new X509Certificate(
      readFileSync(join(root, 'reference/tls/fullchain.pem')),
    );
    for (const name of SERVING_NAMES) assert.equal(certificate.checkHost(name), name);
    assert.ok(new Date(certificate.validTo) - Date.now() < 4 * 24 * 60 * 60 * 1000);
  } finally {
    rmSync(root, { recursive: true });
  }
});

const RUN = [
  'LOAD_TEST_RUN_ID=run001',
  'LOAD_TEST_REPOSITORY=owner/repository',
  `LOAD_TEST_PRODUCTION_COMMIT=${'a'.repeat(40)}`,
  'LOAD_TEST_REFERENCE_ADDRESS=172.26.0.10',
  'LOAD_TEST_DATABASE_HOST=dormduri-load-test-run001.example.ap-northeast-2.rds.amazonaws.com',
  `LOAD_TEST_DATABASE_SECRET_ARN=arn:aws:secretsmanager:ap-northeast-2:${'0'.repeat(12)}:secret:rds!db-x-y`,
  ...['WEB', 'INGRESS', 'API', 'API_MIGRATE', 'OBSERVABILITY_CONFIG'].map(
    (name) => `LOAD_TEST_${name}_DIGEST=sha256:${'0'.repeat(64)}`,
  ),
];

test('run.env is refused by name when a value is missing, wrong or unknown', () => {
  assert.equal(parseRunEnvironment(RUN.join('\n')).LOAD_TEST_RUN_ID, 'run001');
  assert.throws(() => parseRunEnvironment(RUN.slice(1).join('\n')), /LOAD_TEST_RUN_ID$/u);
  assert.throws(
    () =>
      parseRunEnvironment(
        [...RUN, 'LOAD_TEST_DATABASE_HOST=dormduri-db.x.rds.amazonaws.com'].join('\n'),
      ),
    /LOAD_TEST_DATABASE_HOST$/u,
  );
  assert.throws(() => parseRunEnvironment([...RUN, 'EXTRA=1'].join('\n')), /EXTRA$/u);
});
