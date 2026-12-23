import { startBackofficeApi } from './support/api-server';
import { createE2eDatabase } from './support/database';
import { E2E_SCHEMA_ENV } from './support/member-inquiries';
import { seedWithdrawnMember } from './support/retained-data';

/**
 * Starts the real backoffice API (its production build) on a disposable schema and issues the first
 * owner's bootstrap code, the way the Owner will on the host (OA-R10), then writes the retained data of one withdrawn
 * member. The Next server itself is Playwright's webServer. Returns the teardown that stops the API by its PID and drops
 * the schema.
 */
export const E2E_API_PORT = Number(process.env.BACKOFFICE_E2E_API_PORT ?? 4311);
export const OWNER = { email: 'owner@backoffice.test', displayName: 'Owner' } as const;

export default async function globalSetup(): Promise<() => Promise<void>> {
  const database = await createE2eDatabase();
  let api: Awaited<ReturnType<typeof startBackofficeApi>>;
  try {
    api = await startBackofficeApi(database, { port: E2E_API_PORT, owner: OWNER });
  } catch (error) {
    await database.drop();
    throw error;
  }
  try {
    await seedWithdrawnMember(database, api.retentionKeys);
  } catch (error) {
    await api.stop();
    await database.drop();
    throw error;
  }
  // Workers inherit this process's env; the code works once within 15 minutes.
  process.env.BACKOFFICE_E2E_BOOTSTRAP_CODE = api.bootstrapCode;
  process.env[E2E_SCHEMA_ENV] = database.schema;
  return async () => {
    await api.stop();
    await database.drop();
  };
}
