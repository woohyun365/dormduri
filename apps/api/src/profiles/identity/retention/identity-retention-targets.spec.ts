import { describe, expect, it, vi } from 'vitest';
import type { ArchiveJobWorkItem } from '../../../retention/archive-jobs/archive-job.types.js';
import { createRetentionSealKey, generateRetentionKeyPair } from '@repo/retention-data-access';
import { createStaticRetentionVaultSealKeyring } from '../../../retention/config/retention-keys.js';
import { IDENTITY_ARCHIVE_TARGET_HANDLERS } from './identity-retention-targets.js';

describe('identity retention target handlers', () => {
  it('ACADEMIC_IDENTITY_AUDIT 처리기는 학업 identity audit 원문을 vault로 옮기고 hot row를 redaction한다', async () => {
    const now = new Date('2026-05-13T00:00:00.000Z');
    const vaultObjects: Array<Record<string, unknown>> = [];
    const eventUpdates: Array<Record<string, unknown>> = [];
    const event = {
      id: 'academic-event-1',
      userId: 'user-1',
      retainedIdentityId: 'retained-1',
      retainedVaultObjectId: null,
      redactedAt: null,
      redactionReason: null,
      source: 'USER_SELF',
      reason: 'ACADEMIC_CYCLE_ALLOWANCE',
      actorType: 'USER',
      actorId: 'user-1',
      previousCollegeCode: 'CHUNCHEON_ARTS_ENGINEERING',
      nextCollegeCode: 'CHUNCHEON_NURSING',
      previousBirthYear: 2002,
      nextBirthYear: 2002,
      seasonId: null,
      participantId: null,
      reportId: null,
      moderationCaseId: null,
      sanctionId: null,
      approvalReference: null,
      metadata: null,
      changedAt: new Date('2026-05-12T00:00:00.000Z'),
      createdAt: new Date('2026-05-12T00:00:00.000Z'),
    };
    const tx = {
      // The vault hold locks its object row first.
      $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'vault-academic-1' }]),
      retainedIdentity: {
        findUnique: vi.fn().mockResolvedValue({
          holds: [
            {
              holdReason: 'ACCOUNT_DELETION',
              holdUntil: new Date('2026-05-18T00:00:00.000Z'),
              createdAt: new Date('2026-05-12T00:00:00.000Z'),
              retentionCase: { legalHoldReason: null },
            },
          ],
        }),
      },
      retainedIdentityHold: { findMany: vi.fn().mockResolvedValue([]) },
      retentionCase: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'case-academic' }),
      },
      userAcademicIdentityChangeEvent: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([event]),
        update: vi.fn().mockImplementation((input: { data: Record<string, unknown> }) => {
          eventUpdates.push(input.data);
          return Promise.resolve({ id: event.id });
        }),
      },
      retainedVaultObject: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
          vaultObjects.push(data);
          return Promise.resolve({ id: 'vault-academic-1' });
        }),
        update: vi.fn().mockResolvedValue({ id: 'vault-academic-1' }),
      },
      retainedVaultObjectHold: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ id: 'hold-academic' }),
        findMany: vi.fn().mockResolvedValue([]),
      },
    };
    const job = {
      id: 'job-academic',
      target: 'ACADEMIC_IDENTITY_AUDIT',
      status: 'PENDING',
      retainedIdentityId: 'retained-1',
      userId: 'user-1',
      seasonId: null,
      participantId: null,
      matchHistoryEntryId: null,
      threadId: null,
      attemptCount: 0,
      maxAttempts: 5,
      nextRunAt: now,
      lastErrorCode: null,
      manualReviewRequired: false,
      payload: { schemaVersion: 1 },
    } as ArchiveJobWorkItem;
    const prisma = {
      runSerializableTransaction: vi.fn(<T>(callback: (transaction: typeof tx) => T) =>
        callback(tx),
      ),
    };

    const sealKey = createRetentionSealKey({
      publicKey: generateRetentionKeyPair().publicKeyBase64,
      keyVersion: 'academic-test-v1',
    });

    const result = await IDENTITY_ARCHIVE_TARGET_HANDLERS.ACADEMIC_IDENTITY_AUDIT({
      prisma: prisma as never,
      job,
      now,
      retainedVaultOptions: {
        keyring: createStaticRetentionVaultSealKeyring({ ACADEMIC_IDENTITY_AUDIT: sealKey }),
      },
    });

    expect(result).toEqual({ ok: true });
    expect(vaultObjects[0]).toMatchObject({
      target: 'ACADEMIC_IDENTITY_AUDIT_EVENT',
      sourceTable: 'UserAcademicIdentityChangeEvent',
      sourceId: 'academic-event-1',
      subjectUserId: 'user-1',
      subjectRetainedIdentityId: 'retained-1',
      subjectRole: 'USER',
      keyPurpose: 'ACADEMIC_IDENTITY_AUDIT',
      keyVersion: 'academic-test-v1',
    });
    expect(tx.$queryRawTyped).toHaveBeenCalledTimes(1);
    expect(tx.retainedVaultObject.update).toHaveBeenCalledWith({
      where: { id: 'vault-academic-1' },
      data: { disposeAfter: new Date('2026-05-18T00:00:00.000Z') },
    });
    expect(eventUpdates[0]).toMatchObject({
      retainedIdentityId: 'retained-1',
      retainedVaultObjectId: 'vault-academic-1',
      redactedAt: now,
      redactionReason: 'ACCOUNT_DELETION',
      previousCollegeCode: 'REDACTED',
      nextCollegeCode: 'REDACTED',
      previousBirthYear: 0,
      nextBirthYear: 0,
      actorId: null,
    });
  });
});
