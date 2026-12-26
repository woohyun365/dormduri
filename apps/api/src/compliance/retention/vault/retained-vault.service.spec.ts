import { describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@repo/database/client';
import {
  createRetentionIdentityHmacKey,
  createRetentionOpenKeyring,
  createRetentionSealKey,
  generateRetentionKeyPair,
  openRetentionEnvelope,
  parseRetainedNicknameAuditPayload,
  retainedPayloadDigest,
} from '@repo/retention-data-access';
import {
  createEnvRetentionVaultSealKeyring,
  createStaticRetentionVaultSealKeyring,
} from '../config/retention-keys.js';
import { ensureRetentionCaseTx } from './retention-case.repository.js';
import { retainVaultPayloadTx } from './retained-vault.service.js';

describe('retained-vault.service', () => {
  const now = new Date('2026-05-18T00:00:00.000Z');
  const keyPair = generateRetentionKeyPair();
  const sealKey = createRetentionSealKey({
    publicKey: keyPair.publicKeyBase64,
    keyVersion: 'vault-test-v1',
  });
  const keyring = createStaticRetentionVaultSealKeyring({ NICKNAME_AUDIT: sealKey });
  const identityHmacKey = createRetentionIdentityHmacKey({
    key: Buffer.alloc(32, 31),
    keyVersion: 'hmac-test-v1',
  });

  it('env keyring은 RETENTION_VAULT_* canonical 공개키만 사용하고 legacy fallback을 읽지 않는다', () => {
    const envKeys = [
      'RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64',
      'RETENTION_VAULT_CHAT_BODY_KEY_VERSION',
      'RETENTION_CHAT_BODY_PUBLIC_KEY_BASE64',
      'RETENTION_CHAT_BODY_KEY_VERSION',
    ] as const;
    const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

    try {
      for (const key of envKeys) {
        delete process.env[key];
      }
      process.env.RETENTION_CHAT_BODY_PUBLIC_KEY_BASE64 =
        generateRetentionKeyPair().publicKeyBase64;
      process.env.RETENTION_CHAT_BODY_KEY_VERSION = 'legacy-chat-v1';

      expect(createEnvRetentionVaultSealKeyring().getSealKey('CHAT_BODY')).toBeNull();

      process.env.RETENTION_VAULT_CHAT_BODY_PUBLIC_KEY_BASE64 = keyPair.publicKeyBase64;
      process.env.RETENTION_VAULT_CHAT_BODY_KEY_VERSION = 'canonical-chat-v1';

      expect(createEnvRetentionVaultSealKeyring().getSealKey('CHAT_BODY')).toMatchObject({
        keyVersion: 'canonical-chat-v1',
      });
    } finally {
      for (const key of envKeys) {
        const value = previous[key];
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  it('retention case와 vault object를 idempotent하게 생성하고 HMAC digest/hold를 저장한다', async () => {
    const createdCases: Array<Record<string, unknown>> = [];
    const createdObjects: Array<Record<string, unknown>> = [];
    const upsertedHolds: Array<Record<string, unknown>> = [];
    const disposeAfterUpdates: Array<Record<string, unknown>> = [];
    const tx = {
      // The held-row lock of the retention hold function finds the vault object.
      $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'vault-1' }]),
      retentionCase: {
        findFirst: vi.fn().mockResolvedValueOnce(null),
        create: vi.fn().mockImplementation(({ data }) => {
          createdCases.push(data as Record<string, unknown>);
          return Promise.resolve({ id: 'case-1' });
        }),
      },
      retainedVaultObject: {
        findFirst: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'vault-1' }),
        create: vi.fn().mockImplementation(({ data }) => {
          createdObjects.push(data as Record<string, unknown>);
          return Promise.resolve({ id: 'vault-1' });
        }),
        update: vi.fn().mockImplementation(({ data }) => {
          disposeAfterUpdates.push(data as Record<string, unknown>);
          return Promise.resolve({ id: 'vault-1' });
        }),
      },
      retainedVaultObjectHold: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            holdUntil: new Date('2026-05-23T00:00:00.000Z'),
            releasedAt: null,
          }),
        upsert: vi.fn().mockImplementation((input) => {
          upsertedHolds.push(input as Record<string, unknown>);
          return Promise.resolve({ id: 'hold-1' });
        }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      // The archive reads the holds that were added to the anchor; this anchor has none.
      retainedIdentityHold: { findMany: vi.fn().mockResolvedValue([]) },
    } as unknown as Prisma.TransactionClient;

    const retentionCase = await ensureRetentionCaseTx(tx, {
      reason: 'ACCOUNT_DELETION',
      triggerUserId: 'user-a',
      triggerRetainedIdentityId: 'identity-a',
      sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
      sourceId: 'event-a',
      retentionHoldUntil: new Date('2026-05-23T00:00:00.000Z'),
    });

    const first = await retainVaultPayloadTx(
      tx,
      {
        target: 'NICKNAME_AUDIT_EVENT',
        sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
        sourceId: 'event-a',
        subjectUserId: 'user-a',
        subjectRetainedIdentityId: 'identity-a',
        subjectRole: 'USER',
        keyPurpose: 'NICKNAME_AUDIT',
        payloadSchemaVersion: 1,
        plaintext: {
          schemaVersion: 1,
          event: { id: 'event-a', previousNickname: '이전', nextNickname: '다음' },
        },
        aad: 'dormduri:test:event-a',
        retainedAt: now,
        retentionCaseId: retentionCase.id,
        holdReason: 'ACCOUNT_DELETION',
        holdUntil: new Date('2026-05-23T00:00:00.000Z'),
      },
      { keyring, identityHmacKey },
    );
    const second = await retainVaultPayloadTx(
      tx,
      {
        target: 'NICKNAME_AUDIT_EVENT',
        sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
        sourceId: 'event-a',
        subjectUserId: 'user-a',
        subjectRetainedIdentityId: 'identity-a',
        subjectRole: 'USER',
        keyPurpose: 'NICKNAME_AUDIT',
        payloadSchemaVersion: 1,
        plaintext: {
          schemaVersion: 1,
          event: { id: 'event-a', previousNickname: '이전', nextNickname: '다음' },
        },
        aad: 'dormduri:test:event-a',
        retainedAt: now,
        retentionCaseId: retentionCase.id,
        holdReason: 'ACCOUNT_DELETION',
        holdUntil: new Date('2026-05-23T00:00:00.000Z'),
      },
      { keyring, identityHmacKey },
    );

    expect(first).toEqual({ id: 'vault-1', created: true });
    expect(second).toEqual({ id: 'vault-1', created: false });
    expect(createdCases[0]).toMatchObject({
      reason: 'ACCOUNT_DELETION',
      triggerUserId: 'user-a',
      triggerRetainedIdentityId: 'identity-a',
      policyVersion: 'rrpd-v1',
    });
    expect(createdObjects).toHaveLength(1);
    expect(createdObjects[0]).toMatchObject({
      target: 'NICKNAME_AUDIT_EVENT',
      sourceId: 'event-a',
      subjectRole: 'USER',
      keyPurpose: 'NICKNAME_AUDIT',
      keyVersion: 'vault-test-v1',
    });
    expect(createdObjects[0]?.encryptedPayload).toMatchObject({
      schemaVersion: 2,
      algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
      keyVersion: 'vault-test-v1',
    });
    const plaintext = {
      schemaVersion: 1,
      event: { id: 'event-a', previousNickname: '이전', nextNickname: '다음' },
    };
    // Only the private key, which the user API does not hold, opens what it sealed.
    expect(
      openRetentionEnvelope({
        keyring: createRetentionOpenKeyring([
          {
            type: 'x25519',
            keyVersion: 'vault-test-v1',
            privateKeyBase64: keyPair.privateKeyBase64,
          },
        ]),
        envelope: createdObjects[0]?.encryptedPayload,
        aad: Buffer.from('dormduri:test:event-a'),
        parsePlaintext: parseRetainedNicknameAuditPayload,
      }),
    ).toEqual(plaintext);
    expect(createdObjects[0]?.payloadDigest).toBe(
      retainedPayloadDigest(identityHmacKey, plaintext),
    );
    expect(upsertedHolds).toHaveLength(2);
    const firstHold = upsertedHolds[0] as { create?: Record<string, unknown> };
    expect(firstHold.create).toMatchObject({
      retainedVaultObjectId: 'vault-1',
      retentionCaseId: 'case-1',
      holdReason: 'ACCOUNT_DELETION',
    });
    // The vault object's disposeAfter follows its hold in the same transaction.
    expect(disposeAfterUpdates).toEqual([
      { disposeAfter: new Date('2026-05-23T00:00:00.000Z') },
      { disposeAfter: new Date('2026-05-23T00:00:00.000Z') },
    ]);
  });

  describe('식별 정보에 더해진 보존', () => {
    const archiveHold = {
      retentionCaseId: 'archive-case',
      holdReason: 'ACCOUNT_DELETION' as const,
      holdUntil: new Date('2026-05-23T00:00:00.000Z'),
    };
    const addedHold = {
      retentionCaseId: 'approved-case',
      holdReason: 'LEGAL_HOLD' as const,
      holdUntil: null,
      retentionCase: { sourceTable: 'AdminApprovalRequest', sourceId: 'request-a' },
    };
    const snapshotHold = {
      retentionCaseId: 'withdrawal-case',
      holdReason: 'ACCOUNT_DELETION' as const,
      holdUntil: new Date('2026-05-23T00:00:00.000Z'),
      retentionCase: { sourceTable: 'RetainedIdentity', sourceId: 'identity-a' },
    };

    function makeArchiveTx(input: { existing: boolean; identityHolds: unknown[] }) {
      const placed: unknown[] = [];
      const readIdentityHolds = vi.fn().mockResolvedValue(input.identityHolds);
      const tx = {
        $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'vault-1' }]),
        retainedVaultObject: {
          findFirst: vi.fn().mockResolvedValue(input.existing ? { id: 'vault-1' } : null),
          create: vi.fn().mockResolvedValue({ id: 'vault-1' }),
          update: vi.fn().mockResolvedValue({ id: 'vault-1' }),
        },
        retainedVaultObjectHold: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockImplementation(({ create }: { create: unknown }) => {
            placed.push(create);
            return Promise.resolve({ id: 'hold' });
          }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        retainedIdentityHold: { findMany: readIdentityHolds },
      } as unknown as Prisma.TransactionClient;
      return { tx, placed, readIdentityHolds };
    }

    function archive(tx: Prisma.TransactionClient, subjectRetainedIdentityId: string | null) {
      return retainVaultPayloadTx(
        tx,
        {
          target: 'NICKNAME_AUDIT_EVENT',
          sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
          sourceId: 'event-a',
          subjectUserId: 'user-a',
          subjectRetainedIdentityId,
          subjectRole: 'USER',
          keyPurpose: 'NICKNAME_AUDIT',
          payloadSchemaVersion: 1,
          plaintext: { schemaVersion: 1 },
          aad: 'dormduri:test:event-a',
          retainedAt: now,
          ...archiveHold,
        },
        { keyring, identityHmacKey },
      );
    }

    it.each([
      ['새로 보관한', false],
      ['이미 보관된', true],
    ])('%s 객체는 자기 보존과 더해진 보존을 각각의 case로 갖는다', async (_label, existing) => {
      const { tx, placed, readIdentityHolds } = makeArchiveTx({
        existing,
        identityHolds: [snapshotHold, addedHold],
      });

      await archive(tx, 'identity-a');

      expect(readIdentityHolds).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: { retainedIdentityId: 'identity-a', releasedAt: null },
        }),
      );
      expect(placed).toEqual([
        expect.objectContaining({ retainedVaultObjectId: 'vault-1', ...archiveHold }),
        expect.objectContaining({
          retainedVaultObjectId: 'vault-1',
          retentionCaseId: 'approved-case',
          holdReason: 'LEGAL_HOLD',
          holdUntil: null,
        }),
      ]);
    });

    it('식별 정보와 이어지지 않은 객체는 자기 보존만 갖는다', async () => {
      const { tx, placed, readIdentityHolds } = makeArchiveTx({
        existing: false,
        identityHolds: [addedHold],
      });

      await archive(tx, null);

      expect(readIdentityHolds).not.toHaveBeenCalled();
      expect(placed).toEqual([expect.objectContaining(archiveHold)]);
    });
  });
});
