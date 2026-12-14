import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

export type HomeE2eSeedMode = 'current-matching' | 'season-open' | 'post-match' | 'future-preview';

const apiDir = resolve(__dirname, '../../apps/api');
const accessTokenTtlSeconds = 60 * 15;
const sessionTtlSeconds = 60 * 60 * 24;

// The run's disposable schema (global-setup.ts), never the development database. Read when a helper runs: listing the
// tests loads this module without the global setup.
function localDatabaseUrl(): string {
  const url = process.env.HOME_E2E_DATABASE_URL;
  if (!url) throw new Error('HOME_E2E_DATABASE_URL is set by the e2e global setup');
  return url;
}

export function resetHomeE2eSeed(mode: HomeE2eSeedMode) {
  const result = spawnSync('node', ['prisma/seed.js'], {
    cwd: apiDir,
    env: {
      ...process.env,
      DATABASE_URL: localDatabaseUrl(),
      DIRECT_URL: localDatabaseUrl(),
      HOME_E2E_SEED_MODE: mode,
    },
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(`Home E2E seed reset failed for mode ${mode} with exit code ${result.status}`);
  }
}

// Canonical reference seed operates all campuses. Scope the negative fixture to this test,
// and return the previous flag so the caller restores it in finally (workers: 1).
export function setHomeE2eSamcheokOperated(operated: boolean): boolean {
  const result = spawnSync(
    'node',
    [
      '--input-type=module',
      '-e',
      `
        import pg from 'pg';
        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          await client.query('BEGIN');
          const previous = await client.query(
            'SELECT "isOperated" FROM "CampusMaster" WHERE code = $1 FOR UPDATE', ['SAMCHEOK'],
          );
          if (previous.rowCount !== 1) throw new Error('Home E2E campus fixture missing');
          await client.query(
            'UPDATE "CampusMaster" SET "isOperated" = $1 WHERE code = $2',
            [process.env.HOME_E2E_CAMPUS_OPERATED === 'true', 'SAMCHEOK'],
          );
          await client.query('COMMIT');
          process.stdout.write(JSON.stringify(previous.rows[0].isOperated));
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          await client.end();
        }
      `,
    ],
    {
      cwd: apiDir,
      env: {
        ...process.env,
        DATABASE_URL: localDatabaseUrl(),
        HOME_E2E_CAMPUS_OPERATED: String(operated),
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Home E2E campus override failed: ${result.stderr}`);
  }
  const previous: unknown = JSON.parse(result.stdout);
  if (typeof previous !== 'boolean') throw new Error('Invalid Home E2E campus flag');
  return previous;
}

export function issueHomeE2eSessionToken(email: string) {
  const sessionId = randomUUID();
  const accessToken = createOpaqueAccessToken(sessionId);
  const sessionTokenHash = hashOpaqueToken(accessToken);
  const now = Date.now();

  const result = spawnSync(
    'node',
    [
      '--input-type=module',
      '-e',
      `
        import pg from 'pg';

        const requiredEnv = [
          'DATABASE_URL',
          'HOME_E2E_SESSION_EMAIL',
          'HOME_E2E_SESSION_ID',
          'HOME_E2E_SESSION_TOKEN_HASH',
          'HOME_E2E_SESSION_TOKEN_EXPIRES_AT',
          'HOME_E2E_SESSION_EXPIRES_AT',
        ];
        for (const key of requiredEnv) {
          if (!process.env[key]) {
            throw new Error(\`Missing required env: \${key}\`);
          }
        }

        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          const userResult = await client.query(
            'SELECT id FROM "UserAccount" WHERE email = $1 AND "deletedAt" IS NULL LIMIT 1',
            [process.env.HOME_E2E_SESSION_EMAIL],
          );
          const userId = userResult.rows[0]?.id;
          if (!userId) {
            throw new Error(\`Home E2E session user not found: \${process.env.HOME_E2E_SESSION_EMAIL}\`);
          }

          await client.query(
            'DELETE FROM "AuthSession" WHERE "userId" = $1 AND "expiresAt" < NOW()',
            [userId],
          );
          await client.query(
            \`
              INSERT INTO "AuthSession" (
                id,
                "userId",
                "rememberMe",
                "sessionTokenHash",
                "sessionTokenExpiresAt",
                "expiresAt",
                "createdAt",
                "updatedAt"
              )
              VALUES ($1, $2, false, $3, $4::timestamptz, $5::timestamptz, NOW(), NOW())
            \`,
            [
              process.env.HOME_E2E_SESSION_ID,
              userId,
              process.env.HOME_E2E_SESSION_TOKEN_HASH,
              process.env.HOME_E2E_SESSION_TOKEN_EXPIRES_AT,
              process.env.HOME_E2E_SESSION_EXPIRES_AT,
            ],
          );
        } finally {
          await client.end();
        }
      `,
    ],
    {
      cwd: apiDir,
      env: {
        ...process.env,
        DATABASE_URL: localDatabaseUrl(),
        HOME_E2E_SESSION_EMAIL: email,
        HOME_E2E_SESSION_ID: sessionId,
        HOME_E2E_SESSION_TOKEN_HASH: sessionTokenHash,
        HOME_E2E_SESSION_TOKEN_EXPIRES_AT: new Date(
          now + accessTokenTtlSeconds * 1000,
        ).toISOString(),
        HOME_E2E_SESSION_EXPIRES_AT: new Date(now + sessionTtlSeconds * 1000).toISOString(),
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      [`Home E2E session issue failed for ${email} with exit code ${result.status}`, result.stderr]
        .filter(Boolean)
        .join('\n'),
    );
  }

  return accessToken;
}

export function expireHomeE2eAccessToken(accessToken: string) {
  const sessionId = accessToken.split('.')[1];
  if (!sessionId) {
    throw new Error('Home E2E access token does not contain a session id.');
  }

  const result = spawnSync(
    'node',
    [
      '--input-type=module',
      '-e',
      `
        import pg from 'pg';

        const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
        try {
          const update = await client.query(
            \`
              UPDATE "AuthSession"
              SET "sessionTokenExpiresAt" = NOW() - INTERVAL '1 second',
                  "updatedAt" = NOW()
              WHERE id = $1
                AND "revokedAt" IS NULL
            \`,
            [process.env.HOME_E2E_SESSION_ID],
          );
          if (update.rowCount !== 1) {
            throw new Error(\`Home E2E active session not found: \${process.env.HOME_E2E_SESSION_ID}\`);
          }
        } finally {
          await client.end();
        }
      `,
    ],
    {
      cwd: apiDir,
      env: {
        ...process.env,
        DATABASE_URL: localDatabaseUrl(),
        HOME_E2E_SESSION_ID: sessionId,
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    throw new Error(
      [
        `Home E2E access expiry failed for session ${sessionId} with exit code ${result.status}`,
        result.stderr,
      ]
        .filter(Boolean)
        .join('\n'),
    );
  }
}

function createOpaqueAccessToken(sessionId: string) {
  return `v1.${sessionId}.${randomBytes(32).toString('base64url')}`;
}

function hashOpaqueToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
