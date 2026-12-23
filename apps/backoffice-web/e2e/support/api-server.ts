import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import path from 'node:path';
import type { E2eDatabase } from './database';

/**
 * Starts the real backoffice API (its production build) on a disposable database and issues the first
 * owner's bootstrap code, the way the Owner will on the host (OA-R10). The backoffice e2e global setup
 * and the cross-app e2e at the repository root (`e2e/`) start the API through this function.
 */
const API_DIR = path.resolve(__dirname, '../../../backoffice-api');

// The purposes `RETENTION_OPEN_KEYS_JSON` must name (packages/retention/data-access `RETENTION_KEY_PURPOSES`). The e2e opens
// no retained data; production settings need the keys to start.
const OPEN_KEY_PURPOSES = [
  'IDENTITY',
  'CHAT_BODY',
  'NICKNAME_AUDIT',
  'ACADEMIC_IDENTITY_AUDIT',
  'SEASON_PROFILE_HISTORY',
  'MATCH_HISTORY',
  'AUTH_SECURITY_RECORD',
];

function throwawayOpenKeys(): string {
  return JSON.stringify(
    Object.fromEntries(
      OPEN_KEY_PURPOSES.map((purpose) => {
        const { d } = generateKeyPairSync('x25519').privateKey.export({ format: 'jwk' });
        const privateKeyBase64 = Buffer.from(d!, 'base64url').toString('base64');
        return [purpose, [{ type: 'x25519', keyVersion: 'e2e', privateKeyBase64 }]];
      }),
    ),
  );
}

export interface BackofficeApi {
  /** Works once within 15 minutes. */
  readonly bootstrapCode: string;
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

export async function startBackofficeApi(
  database: E2eDatabase,
  { port, owner }: { port: number; owner: { email: string; displayName: string } },
): Promise<BackofficeApi> {
  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: API_DIR,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BACKOFFICE_API_PORT: String(port),
      BACKOFFICE_DATABASE_URL: database.runtimeUrl,
      BACKOFFICE_RETENTION_DATABASE_URL: database.retentionUrl,
      BACKOFFICE_DISCLOSURE_DATABASE_URL: database.disclosureUrl,
      RETENTION_OPEN_KEYS_JSON: throwawayOpenKeys(),
      RETENTION_IDENTITY_HMAC_KEY_BASE64: randomBytes(32).toString('base64'),
      RETENTION_IDENTITY_HMAC_KEY_VERSION: 'e2e',
      AUTH_PERSISTENCE_HMAC_SECRET: randomBytes(32).toString('base64'),
      AUTH_PERSISTENCE_HMAC_KEY_VERSION: 'e2e',
      BACKOFFICE_TOTP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      BACKOFFICE_METRICS_BEARER_TOKEN: randomBytes(24).toString('base64url'),
      BACKOFFICE_RETENTION_JOB_ENABLED: 'false',
      BACKOFFICE_LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const stop = async () => {
    if (api.exitCode === null) {
      api.kill('SIGTERM');
      await new Promise((resolve) => api.once('exit', resolve));
    }
  };
  try {
    await waitForReady(api, port);
    const issued = execFileSync(
      process.execPath,
      ['dist/cli/bootstrap-owner.js', '--email', owner.email, '--display-name', owner.displayName],
      {
        cwd: API_DIR,
        env: { ...process.env, BACKOFFICE_DATABASE_URL: database.runtimeUrl },
        encoding: 'utf8',
      },
    );
    const { code } = JSON.parse(issued.trim().split('\n').at(-1)!) as { code: string };
    return { bootstrapCode: code, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
