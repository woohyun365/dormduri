import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { loginCopy } from '@web/screens/auth/model/loginCopy';

/**
 * A new member for one journey, written straight to the run's schema (global-setup.ts) as the seed writes its fixture
 * members (apps/api/prisma/seed.js): account, password, profile basics, display name and academic identity. The e2e
 * workspace has no Argon2, so the password is the seed fixture's and the hash is copied from the seed viewer. Only the
 * journeys that are about the screen code (signup, password reset) ask for a code; the code checks allow five a minute
 * from one address (apps/api/src/user/auth/auth.controller.ts).
 */
export const AUTH_E2E_PASSWORD = '1q2w3e4r';
const HASH_SOURCE_EMAIL = 'home-e2e-viewer@kangwon.ac.kr';
const apiDir = resolve(__dirname, '../../apps/api');

export interface AuthE2eAccount {
  readonly email: string;
  readonly password: string;
  readonly nickname: string;
}

function databaseUrl(): string {
  const url = process.env.HOME_E2E_DATABASE_URL;
  if (!url) throw new Error('HOME_E2E_DATABASE_URL is set by the e2e global setup');
  return url;
}

/** A school address no other journey of the run uses. */
export function uniqueAuthE2eEmail(label: string): string {
  return `${label}-${randomBytes(4).toString('hex')}@kangwon.ac.kr`;
}

/** A nickname of letters only (the display name rule), unique for the run. */
export function uniqueAuthE2eNickname(): string {
  const letters = [...randomBytes(6)].map((byte) => String.fromCharCode(97 + (byte % 26))).join('');
  return `e${letters}`;
}

/** Runs one script with `pg` from the user API's dependencies against the run's schema. */
export function runAuthE2eSql(script: string, env: Record<string, string>): string {
  const result = spawnSync('node', ['--input-type=module', '-e', script], {
    cwd: apiDir,
    env: { ...process.env, ...env, DATABASE_URL: databaseUrl() },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`auth e2e SQL failed: ${result.stderr}`);
  return result.stdout;
}

export function createAuthE2eAccount(label: string): AuthE2eAccount {
  const account = {
    email: uniqueAuthE2eEmail(label),
    password: AUTH_E2E_PASSWORD,
    nickname: uniqueAuthE2eNickname(),
  };
  runAuthE2eSql(
    `
      import { randomUUID } from 'node:crypto';
      import pg from 'pg';
      const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
      await client.connect();
      try {
        await client.query('BEGIN');
        const source = await client.query(
          'SELECT a.id, c."passwordHash" FROM "UserAccount" a JOIN "UserPasswordCredential" c ON c."userId" = a.id WHERE a."emailNormalized" = $1',
          [process.env.SOURCE_EMAIL],
        );
        if (source.rowCount !== 1) throw new Error('seed viewer missing');
        const from = source.rows[0].id;
        const id = randomUUID();
        const email = process.env.ACCOUNT_EMAIL;
        const nickname = process.env.ACCOUNT_NICKNAME;
        await client.query(
          'INSERT INTO "UserAccount" (id, email, "emailNormalized", "emailVerifiedAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, NOW(), NOW(), NOW())',
          [id, email, email.toLowerCase()],
        );
        await client.query(
          'INSERT INTO "UserPasswordCredential" ("userId", "passwordHash", "createdAt", "updatedAt") VALUES ($1, $2, NOW(), NOW())',
          [id, source.rows[0].passwordHash],
        );
        await client.query(
          'INSERT INTO "UserProfileBasics" ("userId", gender, campus, "createdAt", "updatedAt") SELECT $1, gender, campus, NOW(), NOW() FROM "UserProfileBasics" WHERE "userId" = $2',
          [id, from],
        );
        await client.query(
          'INSERT INTO "UserDisplayIdentity" ("userId", nickname, "nicknameNormalized", "nicknameChangedAt", "createdAt", "updatedAt") VALUES ($1, $2, $3, NULL, NOW(), NOW())',
          [id, nickname, nickname.toLowerCase()],
        );
        await client.query(
          'INSERT INTO "UserAcademicIdentity" ("userId", "collegeCode", "birthYear", "createdAt", "updatedAt") SELECT $1, "collegeCode", "birthYear", NOW(), NOW() FROM "UserAcademicIdentity" WHERE "userId" = $2',
          [id, from],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        await client.end();
      }
    `,
    {
      SOURCE_EMAIL: HASH_SOURCE_EMAIL,
      ACCOUNT_EMAIL: account.email,
      ACCOUNT_NICKNAME: account.nickname,
    },
  );
  return account;
}

/** Logs in on the login screen the page is on (or opens it), and waits until it leaves. */
export async function loginOnScreen(
  page: Page,
  account: Pick<AuthE2eAccount, 'email' | 'password'>,
  { keepSignedIn = false, open = true }: { keepSignedIn?: boolean; open?: boolean } = {},
) {
  if (open) await page.goto('/login');
  await page.getByRole('textbox', { name: loginCopy.emailLabel, exact: true }).fill(account.email);
  await page
    .getByRole('textbox', { name: loginCopy.passwordLabel, exact: true })
    .fill(account.password);
  if (keepSignedIn) await page.getByRole('checkbox', { name: loginCopy.keepSignedIn }).check();
  await page.getByRole('button', { name: loginCopy.submit, exact: true }).click();
  await expect(page).not.toHaveURL(/\/login(?:$|\?)/u);
}
