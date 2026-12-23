import { Client } from 'pg';
import { splitConnectionUrl } from './backoffice-prisma.js';

/**
 * Read-only login smoke of the three backoffice database URLs (infra/backoffice-host/README.md). Each URL must log in as its
 * own LOGIN user, be allowed one read and be refused one read. `LIMIT 0` reads no row: PostgreSQL checks the table
 * privilege before the scan, so a refusal looks the same and no retained row is opened.
 */
interface LoginCheck {
  readonly env: string;
  readonly loginUser: string;
  readonly allowed: string;
  readonly refused: string;
}

export const DATABASE_LOGIN_CHECKS: readonly LoginCheck[] = [
  {
    env: 'BACKOFFICE_DATABASE_URL',
    loginUser: 'dormduri_backoffice',
    allowed: 'SELECT 1 FROM "AdminAccount" LIMIT 0',
    refused: 'SELECT 1 FROM "RetainedIdentity" LIMIT 0',
  },
  {
    env: 'BACKOFFICE_RETENTION_DATABASE_URL',
    loginUser: 'dormduri_backoffice_retention',
    allowed: 'SELECT "absoluteExpiresAt" FROM "AdminSession" LIMIT 0',
    refused: 'SELECT 1 FROM "RetainedIdentity" LIMIT 0',
  },
  {
    env: 'BACKOFFICE_DISCLOSURE_DATABASE_URL',
    loginUser: 'dormduri_backoffice_disclosure',
    allowed: 'SELECT 1 FROM "RetainedIdentity" LIMIT 0',
    refused: 'SELECT 1 FROM "AdminAccount" LIMIT 0',
  },
];

export type LoginSmokeFailure =
  | 'url_missing'
  | 'login_failed'
  | 'login_user_mismatch'
  | 'allowed_read_failed'
  | 'refused_read_allowed'
  | 'refused_read_failed';

export interface LoginSmokeResult {
  readonly env: string;
  readonly loginUser: string;
  readonly failure: LoginSmokeFailure | null;
}

export interface LoginSmokeConnection {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

const INSUFFICIENT_PRIVILEGE = '42501';

/** One short connection of a read-only session. */
export async function connectReadOnly(url: string): Promise<LoginSmokeConnection> {
  const { connectionString, schema } = splitConnectionUrl(url);
  const options = ['-c default_transaction_read_only=on'];
  if (schema) {
    options.push(`-c search_path=${schema}`);
  }
  const client = new Client({
    connectionString,
    application_name: 'dormduri-backoffice-login-smoke',
    connectionTimeoutMillis: 5_000,
    statement_timeout: 5_000,
    options: options.join(' '),
  });
  await client.connect();
  return client;
}

async function checkLogin(
  check: LoginCheck,
  url: string | undefined,
  connect: (url: string) => Promise<LoginSmokeConnection>,
): Promise<LoginSmokeFailure | null> {
  if (!url) {
    return 'url_missing';
  }
  let connection: LoginSmokeConnection;
  try {
    connection = await connect(url);
  } catch {
    return 'login_failed';
  }
  try {
    const { rows } = await connection.query('SELECT current_user AS "loginUser"');
    if (rows[0]?.loginUser !== check.loginUser) {
      return 'login_user_mismatch';
    }
    try {
      await connection.query(check.allowed);
    } catch {
      return 'allowed_read_failed';
    }
    try {
      await connection.query(check.refused);
      return 'refused_read_allowed';
    } catch (error) {
      return (error as { code?: unknown }).code === INSUFFICIENT_PRIVILEGE
        ? null
        : 'refused_read_failed';
    }
  } catch {
    return 'login_failed';
  } finally {
    await connection.end().catch(() => undefined);
  }
}

/** Checks the three URLs one after another. The result names the env key and the LOGIN user, never a URL or an error text. */
export async function runDatabaseLoginSmoke(
  env: NodeJS.ProcessEnv,
  connect: (url: string) => Promise<LoginSmokeConnection> = connectReadOnly,
): Promise<LoginSmokeResult[]> {
  const results: LoginSmokeResult[] = [];
  for (const check of DATABASE_LOGIN_CHECKS) {
    const failure = await checkLogin(check, env[check.env], connect);
    results.push({ env: check.env, loginUser: check.loginUser, failure });
  }
  return results;
}
