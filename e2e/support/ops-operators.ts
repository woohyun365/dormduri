import { readFileSync, writeFileSync } from 'node:fs';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { issueBootstrapCode } from '@backoffice-web/e2e/support/api-server';
import {
  createOperators,
  OPERATOR_FIXTURES,
  OPERATOR_PASSWORD,
  type OperatorKey,
  type SeededOperator,
} from '@backoffice-web/e2e/support/operators';
import { addVirtualAuthenticator } from '@backoffice-web/e2e/support/virtual-authenticator';
import { queryRunSchema } from './ops-database';
import { BACKOFFICE_API_PORT } from './ports';

/**
 * The operators of the operations journeys. The publication journey (legal-publication.spec.ts) registers the run's
 * first owner and approves its own requests, which only a single approver may, so these operators are made after it
 * (ops/operators.setup.ts) and that owner is deactivated first.
 */
export const OPS_BACKOFFICE_DATABASE_URL_ENV = 'OPS_E2E_BACKOFFICE_DATABASE_URL';
export const OPS_OPERATORS_FILE_ENV = 'OPS_E2E_OPERATORS_FILE';

function fromGlobalSetup(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is set by the e2e global setup`);
  return value;
}

/** Makes one operator per role on the run's backoffice API and keeps their passkeys for the journeys. */
export async function seedOperators(): Promise<void> {
  // Nothing to deactivate when the operations projects run alone.
  queryRunSchema(
    `UPDATE "AdminAccount"
        SET status = 'DEACTIVATED', "deactivatedAt" = NOW(), "updatedAt" = NOW()
      WHERE status = 'ACTIVE'`,
  );
  const [owner] = OPERATOR_FIXTURES;
  const code = issueBootstrapCode(fromGlobalSetup(OPS_BACKOFFICE_DATABASE_URL_ENV), {
    email: owner.email,
    displayName: owner.key,
  });
  const operators = await createOperators(`http://127.0.0.1:${BACKOFFICE_API_PORT}`, code);
  writeFileSync(fromGlobalSetup(OPS_OPERATORS_FILE_ENV), JSON.stringify(operators), {
    mode: 0o600,
  });
}

/** Between two tries of a login the backoffice did not take. */
const LOGIN_RETRY_MS = 5_000;

function seededOperator(key: OperatorKey): SeededOperator {
  const operators = JSON.parse(
    readFileSync(fromGlobalSetup(OPS_OPERATORS_FILE_ENV), 'utf8'),
  ) as Record<OperatorKey, SeededOperator>;
  return operators[key];
}

/**
 * Logs a seed operator in on the backoffice login screen with password and passkey, and returns the page on the
 * backoffice home. Each page gets its own authenticator, which starts from the counter the API has stored: a lower one
 * reads as a copied passkey and the login is refused. All operators share one ceiling on logins, which the journeys can
 * reach when they run fast; the login then waits and tries again.
 */
export async function loginOperator(context: BrowserContext, key: OperatorKey): Promise<Page> {
  const { email, passkey } = seededOperator(key);
  const page = await context.newPage();
  const { cdp, authenticatorId } = await addVirtualAuthenticator(context, page, 'internal');
  const [stored] = queryRunSchema<{ counter: string }>(
    'SELECT counter::text FROM "AdminPasskeyCredential" WHERE "credentialId" = $1',
    [passkey.credentialId],
  );
  if (!stored) throw new Error(`no stored passkey of ${key}`);
  await cdp.send('WebAuthn.addCredential', {
    authenticatorId,
    credential: {
      credentialId: Buffer.from(passkey.credentialId, 'base64url').toString('base64'),
      isResidentCredential: false,
      rpId: 'localhost',
      privateKey: passkey.privateKey,
      signCount: Number(stored.counter),
    },
  });
  // The test's own timeout ends the wait.
  while (!(await submitLogin(page, key, email))) await page.waitForTimeout(LOGIN_RETRY_MS);
  return page;
}

/** One login on the login screen. False when the backoffice takes no more logins for now; any other refusal throws. */
async function submitLogin(page: Page, key: OperatorKey, email: string): Promise<boolean> {
  const tooMany = page.getByText('시도가 너무 많습니다. 잠시 뒤 다시 시도하세요.', { exact: true });
  const passkeyButton = page.getByRole('button', { name: 'passkey로 로그인' });
  const home = page.getByRole('heading', { name: `${key}님, 안녕하세요` });
  await page.goto('/login');
  await page.getByLabel('이메일', { exact: true }).fill(email);
  await page.getByLabel('비밀번호', { exact: true }).fill(OPERATOR_PASSWORD);
  await page.getByRole('button', { name: '다음' }).click();
  await expect(passkeyButton.or(tooMany)).toBeVisible();
  if (await tooMany.isVisible()) return false;
  await passkeyButton.click();
  await expect(home.or(tooMany)).toBeVisible();
  return home.isVisible();
}
