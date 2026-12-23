import { describe, expect, it, vi } from 'vitest';
import { createRetentionSealKey, generateRetentionKeyPair } from '@repo/retention-data-access';
import {
  conversationMessageTombstoneText,
  retainAndTombstoneThreadMessagesTx,
  tombstoneConversationMessageTx,
} from './conversation-retained-body.service.js';

describe('conversation retained body owner', () => {
  const bodySealKey = createRetentionSealKey({
    publicKey: generateRetentionKeyPair().publicKeyBase64,
    keyVersion: 'test-v1',
  });

  function createMessageTx(
    initial?: Partial<{
      id: string;
      threadId: string;
      body: string;
      bodyState: 'PLAIN' | 'TOMBSTONED' | 'DISPOSED';
      bodyVersion: number;
    }>,
  ) {
    const message = {
      id: initial?.id ?? 'message-1',
      threadId: initial?.threadId ?? 'thread-1',
      body: initial?.body ?? '원문 메시지',
      bodyState: initial?.bodyState ?? 'PLAIN',
      tombstoneReason: null as string | null,
      tombstonedAt: null as Date | null,
      bodyRetainedAt: null as Date | null,
      bodyVersion: initial?.bodyVersion ?? 1,
      retainedVaultObjectId: null as string | null,
      senderParticipantId: 'participant-1',
      sentAt: new Date('2026-05-14T00:00:00.000Z'),
      senderParticipant: { userId: 'user-1' },
    };
    const retentionCases: unknown[] = [];
    const vaultObjects: Array<Record<string, unknown>> = [];
    const vaultHolds: unknown[] = [];

    return {
      message,
      retentionCases,
      vaultObjects,
      vaultHolds,
      tx: {
        // The held-row lock of the retention hold function finds the vault object.
        $queryRawTyped: vi.fn().mockResolvedValue([{ id: 'vault-object-1' }]),
        retentionCase: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
            const created = { id: 'retention-case-1', ...data };
            retentionCases.push(created);
            return Promise.resolve({ id: created.id });
          }),
        },
        retainedVaultObject: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
            const created = { id: 'vault-object-1', ...data };
            vaultObjects.push(created);
            return Promise.resolve({ id: created.id });
          }),
          update: vi.fn().mockResolvedValue({ id: 'vault-object-1' }),
        },
        retainedVaultObjectHold: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockImplementation((input: unknown) => {
            vaultHolds.push(input);
            return Promise.resolve(input);
          }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        // The archive reads the holds that were added to the sender's anchor; this anchor has none.
        retainedIdentityHold: { findMany: vi.fn().mockResolvedValue([]) },
        conversationMessage: {
          findMany: vi.fn().mockResolvedValue([message]),
          findUnique: vi.fn().mockResolvedValue(message),
          update: vi.fn().mockImplementation(({ data }: { data: Record<string, unknown> }) => {
            if (typeof data.body === 'string') message.body = data.body;
            if (typeof data.bodyState === 'string') message.bodyState = data.bodyState as never;
            if (typeof data.tombstoneReason === 'string') {
              message.tombstoneReason = data.tombstoneReason;
            }
            if (data.tombstonedAt instanceof Date) message.tombstonedAt = data.tombstonedAt;
            if (data.bodyRetainedAt instanceof Date) message.bodyRetainedAt = data.bodyRetainedAt;
            if (typeof data.retainedVaultObjectId === 'string') {
              message.retainedVaultObjectId = data.retainedVaultObjectId;
            }
            if (typeof data.bodyVersion === 'object' && data.bodyVersion) {
              message.bodyVersion += (data.bodyVersion as { increment: number }).increment;
            }
            return Promise.resolve({
              id: message.id,
              threadId: message.threadId,
              body: message.body,
              bodyVersion: message.bodyVersion,
            });
          }),
        },
      },
    };
  }

  it('PLAIN message body를 공통 retained vault에 저장하고 tombstone으로 치환한다', async () => {
    const now = new Date('2026-05-14T00:00:00.000Z');
    const store = createMessageTx({ body: '신고 대응에 필요할 수 있는 원문' });

    const result = await retainAndTombstoneThreadMessagesTx(
      store.tx as never,
      {
        threadId: 'thread-1',
        archiveJobId: 'archive-job-1',
        triggerUserId: 'user-1',
        triggerRetainedIdentityId: 'retained-identity-1',
        now,
      },
      { bodySealKey },
    );

    expect(result).toMatchObject({ scannedCount: 1, retainedCount: 1, tombstonedCount: 1 });
    expect(store.message).toMatchObject({
      body: conversationMessageTombstoneText.ACCOUNT_DELETION_RETENTION,
      bodyState: 'TOMBSTONED',
      tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
      bodyVersion: 2,
      bodyRetainedAt: now,
      retainedVaultObjectId: 'vault-object-1',
    });
    expect(store.retentionCases[0]).toMatchObject({
      reason: 'CHAT_THREAD_ARCHIVE',
      triggerRetainedIdentityId: 'retained-identity-1',
      sourceTable: 'ConversationThread',
      sourceId: 'thread-1',
    });
    expect(store.vaultObjects).toHaveLength(1);
    expect(store.vaultObjects[0]).toMatchObject({
      target: 'CHAT_MESSAGE_BODY',
      sourceTable: 'ConversationMessage',
      sourceId: 'message-1',
      subjectUserId: 'user-1',
      subjectRetainedIdentityId: 'retained-identity-1',
      subjectRole: 'MESSAGE_SENDER',
      keyPurpose: 'CHAT_BODY',
      keyVersion: 'test-v1',
    });
    expect(store.vaultObjects[0]?.payloadDigest).toHaveLength(64);
    expect(store.vaultObjects[0]?.encryptedPayload).toMatchObject({
      schemaVersion: 2,
      algorithm: 'x25519-hkdf-sha256-aes-256-gcm',
      keyVersion: 'test-v1',
    });
    expect(result.events[0]).toMatchObject({
      type: 'conversation.message.tombstoned',
      messageId: 'message-1',
      bodyState: 'TOMBSTONED',
      tombstoneReason: 'ACCOUNT_DELETION_RETENTION',
      body: conversationMessageTombstoneText.ACCOUNT_DELETION_RETENTION,
      bodyVersion: 2,
    });
    expect(result.events[0]).not.toHaveProperty('retainedOriginalBody');
    expect(JSON.stringify(result.events[0])).not.toContain('신고 대응에 필요할 수 있는 원문');
  });

  it('식별 정보에 더해진 보존은 대화마다 한 번 읽어 그 회원의 메시지에만 잇는다', async () => {
    const store = createMessageTx();
    const messages = ['user-1', 'peer-1', 'user-1'].map((userId, index) => ({
      ...store.message,
      id: `message-${index}`,
      senderParticipant: { userId },
    }));
    store.tx.conversationMessage.findMany.mockResolvedValue(messages);
    store.tx.conversationMessage.findUnique.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve(messages.find((message) => message.id === where.id)),
    );
    store.tx.retainedIdentityHold.findMany.mockResolvedValue([
      {
        retentionCaseId: 'approved-case',
        holdReason: 'LEGAL_HOLD',
        holdUntil: null,
        retentionCase: { sourceTable: null, sourceId: null },
      },
    ]);

    await retainAndTombstoneThreadMessagesTx(
      store.tx as never,
      {
        threadId: 'thread-1',
        triggerUserId: 'user-1',
        triggerRetainedIdentityId: 'retained-identity-1',
        now: new Date('2026-05-14T00:00:00.000Z'),
      },
      { bodySealKey },
    );

    expect(store.tx.retainedIdentityHold.findMany).toHaveBeenCalledOnce();
    const cases = store.vaultHolds.map(
      (hold) => (hold as { create: { retentionCaseId: string } }).create.retentionCaseId,
    );
    expect(cases).toEqual([
      'retention-case-1',
      'approved-case',
      'retention-case-1',
      'retention-case-1',
      'approved-case',
    ]);
  });

  it('사용자 메시지 삭제 tombstone은 원문 보존 없이 처리할 수 있다', async () => {
    const now = new Date('2026-05-14T00:00:00.000Z');
    const store = createMessageTx({ body: '사용자가 삭제할 메시지' });

    const event = await tombstoneConversationMessageTx(store.tx as never, {
      messageId: 'message-1',
      reason: 'USER_MESSAGE_DELETED',
      now,
      retainOriginalBody: false,
    });

    expect(store.vaultObjects).toHaveLength(0);
    expect(event).toMatchObject({
      tombstoneReason: 'USER_MESSAGE_DELETED',
      body: conversationMessageTombstoneText.USER_MESSAGE_DELETED,
    });
  });
});
