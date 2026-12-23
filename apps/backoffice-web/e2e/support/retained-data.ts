import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Client } from 'pg';
import type { RetentionSealKeys } from './api-server';
import { adminDatabaseUrl, type E2eDatabase } from './database';

/**
 * What the user API leaves behind for one withdrawn member: the sealed identifier anchor and the sealed bodies of their
 * chat messages. The rows go in as the database owner; the backoffice API opens them with the private half of the keys.
 */
export const WITHDRAWN_MEMBER = {
  email: 'withdrawn-member@example.test',
  originalUserId: randomUUID(),
  messages: ['주말에는 몇 시에 일어나세요?', '내일 다시 이야기해요.'],
} as const;

interface RetentionLibrary {
  readonly RETAINED_IDENTIFIER_AAD: string;
  createRetentionIdentityHmacKey(input: { key: string; keyVersion: string }): unknown;
  createRetentionSealKey(input: { publicKey: string; keyVersion: string }): unknown;
  retainedEmailHash(key: unknown, email: string): string;
  sealRetentionEnvelope(input: { sealKey: unknown; plaintext: object; aad: Buffer }): unknown;
}

// The library is a dependency of the API and not of this app, so it is loaded from the API's directory.
const library = createRequire(path.resolve(__dirname, '../../../backoffice-api/package.json'))(
  '@repo/retention-data-access',
) as RetentionLibrary;

export async function seedWithdrawnMember(
  database: E2eDatabase,
  keys: RetentionSealKeys,
): Promise<void> {
  const seal = (purpose: string, plaintext: object, aad: string) =>
    JSON.stringify(
      library.sealRetentionEnvelope({
        sealKey: library.createRetentionSealKey({
          publicKey: keys.publicKeysBase64[purpose]!,
          keyVersion: keys.keyVersion,
        }),
        plaintext,
        aad: Buffer.from(aad),
      }),
    );
  const { email, originalUserId, messages } = WITHDRAWN_MEMBER;
  const identityId = randomUUID();
  const now = new Date();
  const hmacKey = library.createRetentionIdentityHmacKey({
    key: keys.identityHmacKeyBase64,
    keyVersion: keys.keyVersion,
  });
  // The schema name comes from createE2eDatabase, which builds it from a UUID.
  const table = (name: string) => `"${database.schema}"."${name}"`;
  const client = new Client({ connectionString: adminDatabaseUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO ${table('RetainedIdentity')}
         ("id", "anonymizedActorKey", "displayLabel", "deletedAt", "emailHash", "encryptedIdentifierPayload",
          "identifierKeyVersion", "disposeAfter")
       VALUES ($1, $1, 'withdrawn member', $2, $3, $4, $5, $2::timestamptz + interval '3 years')`,
      [
        identityId,
        now,
        library.retainedEmailHash(hmacKey, email),
        seal(
          'IDENTITY',
          { schemaVersion: 1, originalUserId, email, emailNormalized: email },
          library.RETAINED_IDENTIFIER_AAD,
        ),
        keys.keyVersion,
      ],
    );
    for (const body of messages) {
      const messageId = randomUUID();
      const aad = `CHAT_MESSAGE_BODY:${messageId}`;
      const at = now.toISOString();
      await client.query(
        `INSERT INTO ${table('RetainedVaultObject')}
           ("id", "target", "sourceTable", "sourceId", "subjectRetainedIdentityId", "subjectRole",
            "payloadSchemaVersion", "encryptedPayload", "keyPurpose", "keyVersion", "aad", "retainedAt", "disposeAfter")
         VALUES ($1, 'CHAT_MESSAGE_BODY', 'ConversationMessage', $2, $3, 'MESSAGE_SENDER',
                 1, $4, 'CHAT_BODY', $5, $6, $7, $7::timestamptz + interval '3 years')`,
        [
          randomUUID(),
          messageId,
          identityId,
          seal(
            'CHAT_BODY',
            {
              schemaVersion: 1,
              messageId,
              threadId: randomUUID(),
              senderParticipantId: null,
              sentAt: at,
              body,
              bodyVersionAtRetention: 1,
              retainedAt: at,
              tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
              identityLinkReviewedAt: null,
            },
            aad,
          ),
          keys.keyVersion,
          aad,
          now,
        ],
      );
    }
  } finally {
    await client.end();
  }
}
