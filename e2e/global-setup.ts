import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAddressHmacKey,
  startBackofficeApi,
  type BackofficeApi,
} from '@backoffice-web/e2e/support/api-server';
import { assertPortFree } from '@backoffice-web/e2e/support/port';
import { createCrossAppDatabase } from './support/database';
import { OPS_BACKOFFICE_DATABASE_URL_ENV, OPS_OPERATORS_FILE_ENV } from './support/ops-operators';
import { BACKOFFICE_API_PORT, BACKOFFICE_OWNER, USER_API_PORT } from './support/ports';
import { startUserApi, type UserApi } from './support/user-api';

/**
 * The two APIs on one disposable schema (README). The two Web servers are Playwright's webServer and start before
 * this; they need the APIs only when a page asks. Returns the teardown that stops the APIs and drops the schema.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await assertPortFree(USER_API_PORT);
  await assertPortFree(BACKOFFICE_API_PORT);
  const database = await createCrossAppDatabase();
  // The user API output of this run, where the stub mail sender writes the codes (support/stub-mail.ts). It stays out of
  // test-results and the report, which CI uploads.
  const logDir = mkdtempSync(join(tmpdir(), 'dormduri-e2e-'));
  const stubLog = join(logDir, 'user-api.log');
  let userApi: UserApi | undefined;
  let backofficeApi: BackofficeApi | undefined;
  const teardown = async () => {
    try {
      await backofficeApi?.stop();
      await userApi?.stop();
    } finally {
      rmSync(logDir, { recursive: true, force: true });
      await database.drop();
    }
  };
  try {
    const addressHmacKey = createAddressHmacKey();
    userApi = await startUserApi(database.ownerUrl, {
      port: USER_API_PORT,
      logPath: stubLog,
      addressHmacKey,
    });
    backofficeApi = await startBackofficeApi(database, {
      port: BACKOFFICE_API_PORT,
      owner: BACKOFFICE_OWNER,
      addressHmacKey,
    });
  } catch (error) {
    await teardown();
    throw error;
  }
  // Workers inherit this process's env: the spec helpers reseed and read this schema, and the bootstrap code works once
  // within 15 minutes.
  process.env.HOME_E2E_DATABASE_URL = database.ownerPgUrl;
  process.env.BACKOFFICE_E2E_BOOTSTRAP_CODE = backofficeApi.bootstrapCode;
  process.env.AUTH_E2E_STUB_MAIL_LOG = stubLog;
  // The operators project issues its own owner code and leaves the operators' passkeys beside the log, not in an artifact.
  process.env[OPS_BACKOFFICE_DATABASE_URL_ENV] = database.runtimeUrl;
  process.env[OPS_OPERATORS_FILE_ENV] = join(logDir, 'operators.json');
  return teardown;
}
