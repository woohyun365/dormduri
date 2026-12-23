import { randomBytes, randomUUID } from 'node:crypto';
import {
  createRetentionIdentityHmacKey,
  createRetentionSealKey,
  generateRetentionKeyPair,
  RETAINED_IDENTIFIER_AAD,
  retainedEmailHash,
  RETENTION_KEY_PURPOSES,
  sealRetentionEnvelope,
  type RetentionKeyPurpose,
  type RetentionSealKey,
} from '@repo/retention-data-access';
import type { RetainedVaultObjectTarget } from '@repo/shared/backoffice';
import type { IntegrationSandbox } from './integration-database.js';

const KEY_VERSION = 'test-v1';

/** Fresh retention keys: the disclosure settings of the app and the halves that seal test rows for it. */
export function createRetainedDataKeys(sandbox: IntegrationSandbox) {
  const pairs = Object.fromEntries(
    RETENTION_KEY_PURPOSES.map((purpose) => [purpose, generateRetentionKeyPair()]),
  ) as Record<RetentionKeyPurpose, ReturnType<typeof generateRetentionKeyPair>>;
  const identityHmacKey = randomBytes(32).toString('base64');
  return {
    env: {
      BACKOFFICE_DISCLOSURE_DATABASE_URL: sandbox.disclosureUrl,
      RETENTION_OPEN_KEYS_JSON: JSON.stringify(
        Object.fromEntries(
          RETENTION_KEY_PURPOSES.map((purpose) => [
            purpose,
            [
              {
                type: 'x25519',
                keyVersion: KEY_VERSION,
                privateKeyBase64: pairs[purpose].privateKeyBase64,
              },
            ],
          ]),
        ),
      ),
      RETENTION_IDENTITY_HMAC_KEY_BASE64: identityHmacKey,
      RETENTION_IDENTITY_HMAC_KEY_VERSION: KEY_VERSION,
    },
    hmacKey: createRetentionIdentityHmacKey({ key: identityHmacKey, keyVersion: KEY_VERSION }),
    sealKey: (purpose: RetentionKeyPurpose): RetentionSealKey =>
      createRetentionSealKey({
        publicKey: pairs[purpose].publicKeyBase64,
        keyVersion: KEY_VERSION,
      }),
  };
}

export type RetainedDataKeys = ReturnType<typeof createRetainedDataKeys>;

/** Writes the anchor and vault rows the user API leaves behind when a member withdraws. */
export class RetainedDataFixture {
  constructor(
    private readonly sandbox: IntegrationSandbox,
    private readonly keys: RetainedDataKeys,
  ) {}

  async identity(email: string, deletedAt = new Date()): Promise<{ id: string; userId: string }> {
    const id = randomUUID();
    const userId = randomUUID();
    const envelope = sealRetentionEnvelope({
      sealKey: this.keys.sealKey('IDENTITY'),
      plaintext: {
        schemaVersion: 1,
        originalUserId: userId,
        email,
        emailNormalized: email.toLowerCase(),
      },
      aad: Buffer.from(RETAINED_IDENTIFIER_AAD),
    });
    await this.sandbox.admin.query(
      `INSERT INTO ${this.sandbox.table('RetainedIdentity')}
         ("id", "anonymizedActorKey", "displayLabel", "deletedAt", "emailHash", "encryptedIdentifierPayload",
          "identifierKeyVersion", "disposeAfter")
       VALUES ($1, $1, 'withdrawn member', $2, $3, $4, $5, $2::timestamptz + interval '3 years')`,
      [id, deletedAt, retainedEmailHash(this.keys.hmacKey, email), envelope, KEY_VERSION],
    );
    return { id, userId };
  }

  /** One retained chat message body of the member, `body` in the clear only inside its envelope. */
  async chatMessage(
    identityId: string | null,
    body: string,
    retainedAt = new Date(),
  ): Promise<string> {
    const [id] = await this.chatMessages(identityId, [body], retainedAt);
    return id!;
  }

  async chatMessages(
    identityId: string | null,
    bodies: readonly string[],
    retainedAt = new Date(),
  ): Promise<string[]> {
    const rows = bodies.map((body) => {
      const messageId = randomUUID();
      const aad = `CHAT_MESSAGE_BODY:${messageId}`;
      return {
        id: randomUUID(),
        messageId,
        aad,
        payload: sealRetentionEnvelope({
          sealKey: this.keys.sealKey('CHAT_BODY'),
          plaintext: {
            schemaVersion: 1,
            messageId,
            threadId: randomUUID(),
            senderParticipantId: null,
            sentAt: retainedAt.toISOString(),
            body,
            bodyVersionAtRetention: 1,
            retainedAt: retainedAt.toISOString(),
            tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
            identityLinkReviewedAt: null,
          },
          aad: Buffer.from(aad),
        }),
      };
    });
    await this.sandbox.admin.query(
      `INSERT INTO ${this.sandbox.table('RetainedVaultObject')}
         ("id", "target", "sourceTable", "sourceId", "subjectRetainedIdentityId", "subjectRole",
          "payloadSchemaVersion", "encryptedPayload", "keyPurpose", "keyVersion", "aad", "retainedAt", "disposeAfter")
       SELECT row."id", 'CHAT_MESSAGE_BODY', 'ConversationMessage', row."messageId", $2, 'MESSAGE_SENDER',
              1, row."payload", 'CHAT_BODY', $3, row."aad", $4, $4::timestamptz + interval '3 years'
       FROM jsonb_to_recordset($1::jsonb) AS row("id" text, "messageId" text, "aad" text, "payload" jsonb)`,
      [JSON.stringify(rows), identityId, KEY_VERSION, retainedAt],
    );
    return rows.map((row) => row.id);
  }

  /** One retained object of any kind, sealed as the user API seals that kind. */
  async vaultObject(
    identityId: string,
    target: RetainedVaultObjectTarget,
    keyPurpose: RetentionKeyPurpose,
    plaintext: { readonly schemaVersion: number },
  ): Promise<string> {
    const id = randomUUID();
    const sourceId = randomUUID();
    const aad = `${target}:${sourceId}`;
    await this.sandbox.admin.query(
      `INSERT INTO ${this.sandbox.table('RetainedVaultObject')}
         ("id", "target", "sourceTable", "sourceId", "subjectRetainedIdentityId", "subjectRole",
          "payloadSchemaVersion", "encryptedPayload", "keyPurpose", "keyVersion", "aad")
       VALUES ($1, $2, 'source', $3, $4, 'USER', $5, $6, $7, $8, $9)`,
      [
        id,
        target,
        sourceId,
        identityId,
        plaintext.schemaVersion,
        sealRetentionEnvelope({
          sealKey: this.keys.sealKey(keyPurpose),
          plaintext,
          aad: Buffer.from(aad),
        }),
        keyPurpose,
        KEY_VERSION,
        aad,
      ],
    );
    return id;
  }

  async remove(table: 'RetainedVaultObject' | 'RetainedIdentity', id: string): Promise<void> {
    await this.sandbox.admin.query(`DELETE FROM ${this.sandbox.table(table)} WHERE "id" = $1`, [
      id,
    ]);
  }
}
