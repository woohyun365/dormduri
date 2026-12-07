import { describe, expect, it, vi, type MockedFunction } from 'vitest';
import type { ArchiveJobWorkItem } from '../../retention/archive-jobs/archive-job.types.js';
import { RetentionTargetHandlerRegistry } from '../../retention/composition/retention-target-handler.registry.js';
import type { RetentionReviewJobWorkItem } from '../../retention/review-jobs/retention-review-job.types.js';
import {
  ChatRetentionTargetRegistration,
  createChatRetentionTargetHandlers,
} from './chat-retention-targets.js';
import { createConversationRetainedBodyCipher } from './conversation-retained-body.service.js';

type ReviewJobUpsertInput = {
  where: { target_sourceId: { target: string; sourceId: string } };
  create: { target: string; sourceId: string; dueAt: Date };
};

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
      identityReviewAfter: '2028-05-12T00:00:00.000Z',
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
    retentionReviewJob: {
      upsert: vi.fn().mockResolvedValue({ id: 'review-thread-1' }),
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
  it('ChatRetentionTargetRegistration은 THREAD_RETENTION archive 처리기와 CHAT_IDENTITY_LINK review 처리기를 registry에 등록한다', () => {
    const registry = new RetentionTargetHandlerRegistry();

    new ChatRetentionTargetRegistration(registry);

    expect(Object.keys(registry.archiveHandlers())).toEqual(['THREAD_RETENTION']);
    expect(Object.keys(registry.reviewHandlers())).toEqual(['CHAT_IDENTITY_LINK']);
  });

  it('THREAD_RETENTION 처리기는 archive된 thread의 retained body를 처리하고 review job을 예약한다', async () => {
    const store = createThreadStore('ARCHIVED');
    const handlers = createChatRetentionTargetHandlers();

    const result = await handlers.archive.THREAD_RETENTION!({
      prisma: store.prisma as never,
      job: threadRetentionJob(),
      now,
      retainedVaultOptions: {},
    });

    expect(result).toEqual({ ok: true });
    const reviewJobUpsert = store.tx.retentionReviewJob.upsert as MockedFunction<
      (input: ReviewJobUpsertInput) => Promise<{ id: string }>
    >;
    const reviewJobUpsertInput = reviewJobUpsert.mock.calls[0]?.[0];
    expect(reviewJobUpsertInput?.where.target_sourceId).toEqual({
      target: 'CHAT_IDENTITY_LINK',
      sourceId: 'thread-1',
    });
    expect(reviewJobUpsertInput?.create).toMatchObject({
      target: 'CHAT_IDENTITY_LINK',
      sourceId: 'thread-1',
      dueAt: new Date('2028-05-12T00:00:00.000Z'),
    });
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

  it('CHAT_IDENTITY_LINK review 처리기는 thread의 retained identity link를 검토하고 검토 수와 다음 예약을 돌려준다', async () => {
    const store = createThreadStore('ARCHIVED');
    const handlers = createChatRetentionTargetHandlers({
      bodyCipher: createConversationRetainedBodyCipher({
        key: Buffer.alloc(32, 12),
        keyVersion: 'chat-test-v1',
      }),
    });
    const job = {
      id: 'review-thread-1',
      target: 'CHAT_IDENTITY_LINK',
      sourceId: 'thread-1',
      attemptCount: 0,
      maxAttempts: 5,
      payload: null,
      manualReviewRequired: false,
    } as RetentionReviewJobWorkItem;

    const result = await handlers.review.CHAT_IDENTITY_LINK!({
      prisma: store.prisma as never,
      job,
      now,
    });

    expect(result).toEqual({
      ok: true,
      reviewedCount: 0,
      minimizedCount: 0,
      rescheduleAt: null,
    });
    expect(store.prisma.runSerializableTransaction).toHaveBeenCalledTimes(1);
    expect(store.tx.conversationMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { threadId: 'thread-1', retainedVaultObjectId: { not: null } },
      }),
    );
  });
});
