import { hashAuthPersistenceDimension } from '@repo/account-data-access';
import type { AddressLookupKey } from '../config/backoffice-settings.js';
import { connectReadOnly, type LoginSmokeConnection } from './database-login-smoke.js';

/**
 * Whether this host has the address HMAC key of the user API (infra/release/runbooks/backoffice-stage-deploy.md). With
 * another key a code mail lookup finds nothing and gives no error, so the deploy compares one stored hash. The newest
 * login under this key version names a member and holds the hash of the address; the same address must give it again.
 * `unverified` means there was no such login to compare.
 */
export type LookupKeyResult = 'match' | 'mismatch' | 'unverified' | 'failed';

/** Only columns the runtime role may read (role-grant-matrix.csv). A withdrawn member's address is no longer the one hashed. */
const NEWEST_LOGIN = `SELECT member."emailNormalized", event."emailHash"
  FROM "AuthSecurityEvent" AS event
  JOIN "UserAccount" AS member ON member."id" = event."targetUserId" AND member."deletedAt" IS NULL
  WHERE event."type" = 'LOGIN_SUCCESS' AND starts_with(event."emailHash", $1)
  ORDER BY event."createdAt" DESC
  LIMIT 1`;

/** The result is one word: no address, hash, key or error text leaves this function. */
export async function runLookupKeyCheck(
  databaseUrl: string,
  { secret, keyVersion }: AddressLookupKey,
  connect: (url: string) => Promise<LoginSmokeConnection> = connectReadOnly,
): Promise<LookupKeyResult> {
  let connection: LoginSmokeConnection | undefined;
  try {
    connection = await connect(databaseUrl);
    const { rows } = await connection.query(NEWEST_LOGIN, [`${keyVersion}:`]);
    const login = rows[0];
    if (!login) return 'unverified';
    const expected = hashAuthPersistenceDimension(
      'subject',
      String(login.emailNormalized),
      secret,
      keyVersion,
    );
    return login.emailHash === expected ? 'match' : 'mismatch';
  } catch {
    return 'failed';
  } finally {
    await connection?.end().catch(() => undefined);
  }
}
