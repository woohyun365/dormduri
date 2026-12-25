import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@repo/database/client';
import { Prisma } from '@repo/database/client';
import { RetentionWorkerPrismaService } from '#platform/database/prisma.service.js';
import { collectRetentionKeyVersionCounts } from '#compliance/retention/observability/retention-backlog-snapshot.query.js';
import { createIntegrationApp } from '#api-test/integration/_support/integration-app.js';
import {
  createIntegrationAdminPrisma,
  createIntegrationDatabaseSandbox,
  type IntegrationDatabaseSandbox,
} from '#api-test/integration/_support/integration-db.js';
import { cleanupIntegrationTestResources } from '#api-test/integration/_support/integration-suite.js';

// The key version gauge decides when a private key may be deleted (data-retention.md DR-R24), so it must count the rows
// that still hold a sealed payload and skip the rows whose payload column is SQL NULL.
describe('retention key version counts integration', () => {
  let sandbox: IntegrationDatabaseSandbox;
  let adminPrisma: PrismaClient;
  let retentionPrisma: RetentionWorkerPrismaService;
  let closeApp: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    sandbox = await createIntegrationDatabaseSandbox('retention_key_versions');
    adminPrisma = createIntegrationAdminPrisma(sandbox);
    const { app } = await createIntegrationApp();
    closeApp = async () => {
      await app.close();
      await adminPrisma.$disconnect();
    };
    retentionPrisma = app.get(RetentionWorkerPrismaService);
  });

  afterAll(async () => {
    await cleanupIntegrationTestResources({ closeApp, cleanupDatabase: sandbox.cleanup });
  });

  it('counts sealed rows per key version and skips a row without a payload', async () => {
    const sealed = { schemaVersion: 2, ciphertext: 'sealed' };
    const identities: [string, string | null, Prisma.InputJsonValue | typeof Prisma.DbNull][] = [
      ['a', 'x25519-a', sealed],
      ['b', 'x25519-a', sealed],
      ['c', 'x25519-b', sealed],
      ['d', 'x25519-b', Prisma.DbNull],
      ['e', 'x25519-c', Prisma.DbNull],
      ['f', null, Prisma.DbNull],
    ];
    await adminPrisma.retainedIdentity.createMany({
      data: identities.map(([id, identifierKeyVersion, encryptedIdentifierPayload]) => ({
        id: `identity-${id}`,
        anonymizedActorKey: `actor-${id}`,
        displayLabel: 'withdrawn member',
        deletedAt: new Date('2026-05-20T00:00:00.000Z'),
        identifierKeyVersion,
        encryptedIdentifierPayload,
      })),
    });
    await adminPrisma.retainedVaultObject.createMany({
      data: [
        { id: 'object-a', keyVersion: 'x25519-a', encryptedPayload: sealed },
        { id: 'object-b', keyVersion: 'x25519-b', encryptedPayload: Prisma.DbNull },
      ].map((row) => ({
        ...row,
        target: 'NICKNAME_AUDIT_EVENT' as const,
        sourceTable: 'UserDisplayIdentityNicknameChangeEvent',
        sourceId: row.id,
        subjectRole: 'USER' as const,
        payloadSchemaVersion: 2,
        keyPurpose: 'NICKNAME_AUDIT',
        aad: row.id,
      })),
    });

    const counts = await collectRetentionKeyVersionCounts(retentionPrisma);
    expect([...counts.identity].sort((a, b) => a.keyVersion.localeCompare(b.keyVersion))).toEqual([
      { keyVersion: 'x25519-a', count: 2 },
      { keyVersion: 'x25519-b', count: 1 },
    ]);
    expect(counts.vault).toEqual([{ keyVersion: 'x25519-a', count: 1 }]);
  });
});
