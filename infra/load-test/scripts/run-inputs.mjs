#!/usr/bin/env node
// 회차마다 새로 만드는 secret과 인증서(infra/load-test/README.md '회차 secret'). 운영 값을 복사하지 않는다. master 비밀번호는
// 표준 입력(Secrets Manager 응답)으로만 받고, 결과는 이 host의 0600 파일로만 쓴다. 화면에는 파일 수만 낸다.
//   aws secretsmanager get-secret-value … | node run-inputs.mjs
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createRuntimeSecrets } from '../../rehearsal/scripts/full-stack/runtime-inputs.mjs';
import { addressPrefix } from '../mail-sink/server.mjs';
import { INPUTS, readRunEnvironment } from './run-context.mjs';

const DATABASE = 'dormduri';
const CA_PATH = '/etc/dormduri/rds-ca/root.pem';
export const SERVING_NAMES = Object.freeze(['dormduri.com', 'www.dormduri.com']);
const KEY_VERSION = 'load-test-v1';
const hex = (bytes = 32) => randomBytes(bytes).toString('hex');

/** PostgreSQL이 저장하는 SCRAM-SHA-256 verifier. 비밀번호 원문이 SQL과 DB log에 들어가지 않게 이것만 보낸다. */
export function scramVerifier(password, salt = randomBytes(16), iterations = 4096) {
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const key = (name) => createHmac('sha256', salted).update(name).digest();
  const stored = createHash('sha256').update(key('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${stored}:${key('Server Key').toString('base64')}`;
}

/** 회차 파일의 경로와 내용. 파일을 쓰지 않는다. */
export function createRunInputs({ runId, databaseHost, master, now = new Date() }) {
  if (!master?.username || !master?.password)
    throw new Error('master secret has no username or password');
  const secrets = createRuntimeSecrets();
  const samplerPassword = hex();
  const sesAccessKey = `LOADTEST${hex(8).toUpperCase()}`;
  const url = (user, password, tls) =>
    `postgresql://${user}:${encodeURIComponent(password)}@${databaseHost}:5432/${DATABASE}?${tls}`;
  // 두 TLS 형식은 infra/database/README.md 'RDS SSL / CA bundle'의 runtime 형식과 migration 형식이다.
  const runtimeTls = `sslmode=verify-full&sslrootcert=${CA_PATH}`;
  const migrationTls = `sslmode=require&sslcert=${CA_PATH}&sslaccept=strict`;
  const mailAddress = (name) => `${addressPrefix(runId)}${name}@load-test.invalid`;

  const vault = {
    ACADEMIC_IDENTITY_AUDIT: secrets.retentionVaultAcademicIdentityAudit,
    AUTH_SECURITY_RECORD: secrets.retentionVaultAuthSecurityRecord,
    CHAT_BODY: secrets.retentionVault,
    MATCH_HISTORY: secrets.retentionVaultMatchHistory,
    NICKNAME_AUDIT: secrets.retentionVaultNicknameAudit,
    SEASON_PROFILE_HISTORY: secrets.retentionVaultSeasonProfileHistory,
  };
  const runtime = {
    AUTH_MAIL_ENVELOPE_ENCRYPTION_KEY_BASE64: secrets.authMailEnvelope,
    AUTH_PERSISTENCE_HMAC_SECRET: secrets.authPersistenceHmac,
    AUTH_SIGNUP_ALLOWLIST: '[]',
    CHAT_THREAD_LIST_CURSOR_HMAC_SECRET: secrets.chatCursor,
    DATABASE_URL: url('dormduri_api', secrets.runtimePassword, runtimeTls),
    LOG_HASH_SECRET: secrets.logHash,
    METRICS_BEARER_TOKEN: secrets.metricsToken,
    PROFILE_DETAIL_ENTRY_TOKEN_HMAC_SECRET: secrets.profileEntry,
    REALTIME_ADAPTER_MESSAGE_KEY_BASE64: secrets.realtimeAdapterMessage,
    RETENTION_IDENTITY_HMAC_KEY_BASE64: secrets.retentionIdentityHmac,
    RETENTION_IDENTITY_HMAC_KEY_VERSION: KEY_VERSION,
    RETENTION_IDENTITY_KEY_VERSION: KEY_VERSION,
    RETENTION_IDENTITY_PUBLIC_KEY_BASE64: secrets.retentionIdentity,
    RETENTION_WORKER_DATABASE_URL: url(
      'dormduri_retention_worker',
      secrets.retentionPassword,
      runtimeTls,
    ),
    ROOMMATE_SEARCH_CURSOR_HMAC_SECRET: secrets.roommateCursor,
    SES_FROM_EMAIL: mailAddress('from'),
    SES_REPLY_TO_EMAIL: mailAddress('reply'),
    VERIFICATION_CODE_HMAC_SECRET: secrets.verificationHmac,
    ...Object.fromEntries(
      Object.entries(vault).flatMap(([name, key]) => [
        [`RETENTION_VAULT_${name}_PUBLIC_KEY_BASE64`, key],
        [`RETENTION_VAULT_${name}_KEY_VERSION`, KEY_VERSION],
      ]),
    ),
  };
  const passwords = {
    dormduri_migrator: secrets.migrationPassword,
    dormduri_api: secrets.runtimePassword,
    dormduri_retention_worker: secrets.retentionPassword,
  };
  const json = (value) => `${JSON.stringify(value)}\n`;
  return {
    // 참조 host로 넘기는 것
    'reference/runtime.json': json(runtime),
    'reference/migration.json': json({
      MIGRATION_DATABASE_URL: url('dormduri_migrator', secrets.migrationPassword, migrationTls),
    }),
    // Slack 주소는 닿지 않는 자리 값이다. Alertmanager는 받는 곳이 없는 설정으로 뜬다.
    'reference/observability.json': json({
      GRAFANA_ADMIN_PASSWORD: secrets.grafanaPassword,
      SLACK_ALERT_WEBHOOK_URL: 'https://load-test.invalid/unused',
    }),
    'reference/ses-credentials.json': json({
      Version: 1,
      AccessKeyId: sesAccessKey,
      SecretAccessKey: hex(20),
      SessionToken: hex(20),
      Expiration: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    }),
    'reference/mail-sink/access-key-id': `${sesAccessKey}\n`,
    'reference/mail-sink/token': `${hex()}\n`,
    'reference/master-url': `${url(master.username, master.password, runtimeTls)}\n`,
    // 법적 문서 seed는 node-postgres로 돌아 runtime TLS 형식이 필요하다. 쓰는 user는 migration user다.
    'reference/seed-url': `${url('dormduri_migrator', secrets.migrationPassword, runtimeTls)}\n`,
    'reference/passwords.sql': Object.entries(passwords)
      .map(([user, password]) => `ALTER ROLE ${user} PASSWORD '${scramVerifier(password)}';\n`)
      .join(''),
    // 표본 user는 role smoke가 끝난 뒤에 만든다. 읽기 통계(pg_monitor) 말고는 권한이 없다.
    'reference/sampler.sql': [
      `CREATE ROLE dormduri_load_sampler LOGIN CONNECTION LIMIT 2 PASSWORD '${scramVerifier(samplerPassword)}';`,
      'GRANT pg_monitor TO dormduri_load_sampler;',
      `GRANT CONNECT ON DATABASE ${DATABASE} TO dormduri_load_sampler;`,
      '',
    ].join('\n'),
    // 부하 host에만 두는 것
    'sampler-password': `${samplerPassword}\n`,
  };
}

function writeInput(root, path, content) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
  writeFileSync(target, content, { mode: 0o600, flag: 'wx' });
}

/** 자체 서명 인증서. k6는 이 인증서만 믿으므로(run-k6.sh) 운영 인증서로는 연결되지 않는다. */
export function writeCertificate(root) {
  const directory = join(root, 'reference/tls');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const names = SERVING_NAMES.map((name) => `DNS:${name}`).join(',');
  execFileSync(
    'openssl',
    [
      ...[
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '3',
      ],
      ...['-subj', '/CN=dormduri-load-test', '-addext', `subjectAltName=${names}`],
      ...['-keyout', join(directory, 'privkey.pem'), '-out', join(directory, 'fullchain.pem')],
    ],
    { stdio: 'ignore' },
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const run = readRunEnvironment();
  if (existsSync(join(INPUTS, 'reference')))
    throw new Error('run inputs already exist; a run makes them once');
  const master = JSON.parse(readFileSync(0, 'utf8'));
  const files = createRunInputs({
    runId: run.LOAD_TEST_RUN_ID,
    databaseHost: run.LOAD_TEST_DATABASE_HOST,
    master,
  });
  for (const [path, content] of Object.entries(files)) writeInput(INPUTS, path, content);
  writeCertificate(INPUTS);
  process.stdout.write(`run inputs written: ${Object.keys(files).length + 2} files\n`);
}
