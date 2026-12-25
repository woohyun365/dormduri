import { describe, expect, it, vi } from 'vitest';
import type { ArchiveJobWorkItem } from '#compliance/retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '#compliance/retention/composition/retention-target-handler.registry.js';
import {
  ChatRetentionTargetRegistration,
  createChatRetentionTargetHandlers,
} from './chat-retention-targets.js';

const now = new Date('2026-05-13T00:00:00.000Z');

function threadRetentionJob(): ArchiveJobWorkItem {
  return {
    id: 'job-thread',
    target: 'THREAD_RETENTION',
    status: 'PENDING',
    retainedIdentityId: 'retained-1',
    userId: 'user-1',
    seasonId: null,
    participantId: null,
    matchHistoryEntryId: null,
    threadId: 'thread-1',
    attemptCount: 0,
    maxAttempts: 5,
    nextRunAt: now,
    lastErrorCode: null,
    manualReviewRequired: false,
    payload: {
      schemaVersion: 1,
    },
  };
}

function createThreadStore(threadStatus: 'OPEN' | 'READ_ONLY' | 'ARCHIVED') {
  const tx = {
    conversationMessage: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    retentionCase: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'case-chat' }),
    },
  };

  return {
    tx,
    prisma: {
      conversationThread: {
        findUnique: vi.fn().mockResolvedValue({ id: 'thread-1', status: threadStatus }),
      },
      runSerializableTransaction: vi.fn(<T>(callback: (transaction: typeof tx) => T) =>
        callback(tx),
      ),
    },
  };
}

describe('chat retention target handlers', () => {
  it('ChatRetentionTargetRegistration은 THREAD_RETENTION archive 처리기를 registry에 등록한다', () => {
    const registry = new RetentionTargetHandlerRegistry();

    new ChatRetentionTargetRegistration(registry);

    expect(Object.keys(registry.archiveHandlers())).toEqual(['THREAD_RETENTION']);
  });

  it('THREAD_RETENTION 처리기는 archive된 thread의 retained body를 보존 case 아래 처리한다', async () => {
    const store = createThreadStore('ARCHIVED');
    const handlers = createChatRetentionTargetHandlers();

    const result = await handlers.archive.THREAD_RETENTION!({
      prisma: store.prisma as never,
      job: threadRetentionJob(),
      now,
      retainedVaultOptions: {},
    });

    expect(result).toEqual({ ok: true });
    expect(store.prisma.runSerializableTransaction).toHaveBeenCalledTimes(1);
    expect(store.tx.retentionCase.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reason: 'CHAT_THREAD_ARCHIVE',
          sourceTable: 'ConversationThread',
          sourceId: 'thread-1',
        }) as unknown,
      }),
    );
  });

  it('THREAD_RETENTION 처리기는 thread가 archive 전이면 대기 조건을 돌려주고 transaction을 열지 않는다', async () => {
    const store = createThreadStore('READ_ONLY');
    const handlers = createChatRetentionTargetHandlers();

    const result = await handlers.archive.THREAD_RETENTION!({
      prisma: store.prisma as never,
      job: threadRetentionJob(),
      now,
      retainedVaultOptions: {},
    });

    expect(result).toEqual({ ok: false, waitingCondition: true, errorCode: 'THREAD_NOT_ARCHIVED' });
    expect(store.prisma.runSerializableTransaction).not.toHaveBeenCalled();
  });
});
