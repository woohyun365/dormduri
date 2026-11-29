import { startBackofficeApi, type BackofficeApi } from '@backoffice-web/e2e/support/backoffice-api';
import { createCrossAppDatabase } from './support/database';
import { BACKOFFICE_API_PORT, BACKOFFICE_OWNER, USER_API_PORT } from './support/ports';
import { assertPortFree, startUserApi, type UserApi } from './support/user-api';

/**
 * The two APIs on one disposable schema (README). The two Web servers are Playwright's webServer and start before
 * this; they need the APIs only when a page asks. Returns the teardown that stops the APIs and drops the schema.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await assertPortFree(USER_API_PORT);
  await assertPortFree(BACKOFFICE_API_PORT);
  const database = await createCrossAppDatabase();
  let userApi: UserApi | undefined;
  let backofficeApi: BackofficeApi | undefined;
  const teardown = async () => {
    try {
      await backofficeApi?.stop();
      await userApi?.stop();
    } finally {
      await database.drop();
    }
  };
  try {
    userApi = await startUserApi(database.ownerUrl, { port: USER_API_PORT });
    backofficeApi = await startBackofficeApi(database, {
      port: BACKOFFICE_API_PORT,
      owner: BACKOFFICE_OWNER,
    });
  } catch (error) {
    await teardown();
    throw error;
  }
  // Workers inherit this process's env: the spec helpers reseed and read this schema, and the bootstrap code works once
  // within 15 minutes.
  process.env.HOME_E2E_DATABASE_URL = database.ownerPgUrl;
  process.env.BACKOFFICE_E2E_BOOTSTRAP_CODE = backofficeApi.bootstrapCode;
  return teardown;
}
