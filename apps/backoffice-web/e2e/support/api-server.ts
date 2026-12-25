import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import path from 'node:path';
import type { E2eDatabase } from './database';
import { assertPortFree } from './port';

/**
 * Starts the real backoffice API (its production build) on a disposable database and issues the first
 * owner's bootstrap code, the way the Owner will on the host (OA-R10). The backoffice e2e global setup
 * and the cross-app e2e at the repository root (`e2e/`) start the API through this function.
 */
const API_DIR = path.resolve(__dirname, '../../../backoffice-api');

// The purposes `RETENTION_OPEN_KEYS_JSON` must name (packages/retention/data-access `RETENTION_KEY_PURPOSES`).
const OPEN_KEY_PURPOSES = [
  'IDENTITY',
  'CHAT_BODY',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'AUTH_SECURITY_RECORD',
];

/** The halves of the API's retention keys that write retained rows for it (support/retained-data.ts). */
export interface RetentionSealKeys {
  readonly keyVersion: string;
  /** Raw X25519 public keys by purpose. */
  readonly publicKeysBase64: Readonly<Record<string, string>>;
  readonly identityHmacKeyBase64: string;
}

/**
 * The key the user API stores addresses with (`AUTH_PERSISTENCE_HMAC_*`). The backoffice finds the code requests of an
 * address only when both APIs hold the same secret and version, as in production.
 */
export interface AddressHmacKey {
  readonly secret: string;
  readonly keyVersion: string;
}

export function createAddressHmacKey(): AddressHmacKey {
  return { secret: randomBytes(32).toString('base64'), keyVersion: 'e2e' };
}

const base64 = (urlSafe: string) => Buffer.from(urlSafe, 'base64url').toString('base64');

/** Throwaway retention keys: the API's private half in its env and the public half for the test rows. */
function createRetentionKeys(): { env: Record<string, string>; seal: RetentionSealKeys } {
  const keyVersion = 'e2e';
  const pairs = OPEN_KEY_PURPOSES.map((purpose) => {
    const { d, x } = generateKeyPairSync('x25519').privateKey.export({ format: 'jwk' });
    return { purpose, privateKeyBase64: base64(d!), publicKeyBase64: base64(x!) };
  });
  const identityHmacKeyBase64 = randomBytes(32).toString('base64');
  return {
    env: {
      RETENTION_OPEN_KEYS_JSON: JSON.stringify(
        Object.fromEntries(
          pairs.map(({ purpose, privateKeyBase64 }) => [
            purpose,
            [{ type: 'x25519', keyVersion, privateKeyBase64 }],
          ]),
        ),
      ),
      RETENTION_IDENTITY_HMAC_KEY_BASE64: identityHmacKeyBase64,
      RETENTION_IDENTITY_HMAC_KEY_VERSION: keyVersion,
    },
    seal: {
      keyVersion,
      publicKeysBase64: Object.fromEntries(
        pairs.map(({ purpose, publicKeyBase64 }) => [purpose, publicKeyBase64]),
      ),
      identityHmacKeyBase64,
    },
  };
}

export interface BackofficeApi {
  /** Works once within 15 minutes. */
  readonly bootstrapCode: string;
  readonly retentionKeys: RetentionSealKeys;
  /** Stops the API by its PID. */
  stop(): Promise<void>;
}

async function waitForReady(
  api: ChildProcess,
  port: number,
  deadline = Date.now() + 30_000,
): Promise<void> {
  while (Date.now() < deadline) {
    if (api.exitCode !== null) throw new Error(`backoffice API exited with ${api.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health/ready`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('backoffice API did not become ready');
}

/** The first owner's code from the operations command (OA-R10). It refuses while an active operator account exists. */
export function issueBootstrapCode(
  runtimeUrl: string,
  owner: { email: string; displayName: string },
): string {
  const issued = execFileSync(
    process.execPath,
    ['dist/cli/bootstrap-owner.js', '--email', owner.email, '--display-name', owner.displayName],
    {
      cwd: API_DIR,
      env: { ...process.env, BACKOFFICE_DATABASE_URL: runtimeUrl },
      encoding: 'utf8',
    },
  );
  return (JSON.parse(issued.trim().split('\n').at(-1)!) as { code: string }).code;
}

export async function startBackofficeApi(
  database: E2eDatabase,
  {
    port,
    owner,
    addressHmacKey = createAddressHmacKey(),
  }: {
    port: number;
    owner: { email: string; displayName: string };
    /** Given when a user API runs on the same database. */
    addressHmacKey?: AddressHmacKey;
  },
): Promise<BackofficeApi> {
  await assertPortFree(port);
  const retentionKeys = createRetentionKeys();
  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: API_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BACKOFFICE_API_PORT: String(port),
      BACKOFFICE_DATABASE_URL: database.runtimeUrl,
      BACKOFFICE_RETENTION_DATABASE_URL: database.retentionUrl,
      BACKOFFICE_DISCLOSURE_DATABASE_URL: database.disclosureUrl,
      ...retentionKeys.env,
      AUTH_PERSISTENCE_HMAC_SECRET: addressHmacKey.secret,
      AUTH_PERSISTENCE_HMAC_KEY_VERSION: addressHmacKey.keyVersion,
      BACKOFFICE_TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      BACKOFFICE_METRICS_BEARER_TOKEN: randomBytes(24).toString('base64url'),
      BACKOFFICE_RETENTION_JOB_ENABLED: 'false',
      BACKOFFICE_LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  // A hook that runs out of time leaves this call unfinished, so no caller holds `stop`: the API ends with this process.
  const killWithProcess = () => api.kill('SIGTERM');
  process.once('exit', killWithProcess);
  api.once('exit', () => process.off('exit', killWithProcess));
  const stop = async () => {
    if (api.exitCode === null) {
      api.kill('SIGTERM');
      await new Promise((resolve) => api.once('exit', resolve));
    }
  };
  try {
    await waitForReady(api, port);
    const bootstrapCode = issueBootstrapCode(database.runtimeUrl, owner);
    return { bootstrapCode, retentionKeys: retentionKeys.seal, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
