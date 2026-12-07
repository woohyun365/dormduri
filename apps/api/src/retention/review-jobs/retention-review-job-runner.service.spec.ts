import { describe, expect, it, vi } from 'vitest';
import { retryDueRetentionReviewJobs } from './retention-review-job-runner.service.js';

type RetentionReviewJobUpdateInput = {
  where: { id: string };
  data: Record<string, unknown>;
};

function createAccessLogDisposalStore(input: { nextDueAt?: Date | null }) {
  const updates: RetentionReviewJobUpdateInput[] = [];
  const retentionReviewJob = {
    update: vi.fn().mockImplementation((update: RetentionReviewJobUpdateInput) => {
      updates.push(update);
      return Promise.resolve(undefined);
    }),
  };
  const retentionAccessLog = {
    findFirst: vi
      .fn()
      .mockResolvedValue(input.nextDueAt ? { logRetentionHoldUntil: input.nextDueAt } : null),
  };
  const claimedReviewJob = {
    id: 'review-access-log-disposal',
    target: 'ACCESS_LOG_DISPOSAL',
    sourceId: 'retention-access-log-hard-disposal',
    attemptCount: 0,
    maxAttempts: 5,
    payload: null,
    manualReviewRequired: false,
  };

  return {
    prisma: {
      $queryRawTyped: vi
        .fn()
        .mockResolvedValueOnce([claimedReviewJob])
        .mockResolvedValueOnce([{ id: 'log-1' }, { id: 'log-2' }]),
      retentionReviewJob,
      retentionAccessLog,
    },
    updates,
  };
}

function createOwnerReviewJobStore(jobId: string) {
  const updates: RetentionReviewJobUpdateInput[] = [];
  const claimedReviewJob = {
    id: jobId,
    target: 'CHAT_IDENTITY_LINK',
    sourceId: 'thread-1',
    attemptCount: 0,
    maxAttempts: 5,
    payload: null,
    manualReviewRequired: false,
  };

  return {
    prisma: {
      $queryRawTyped: vi.fn().mockResolvedValueOnce([claimedReviewJob]),
      retentionReviewJob: {
        update: vi.fn().mockImplementation((update: RetentionReviewJobUpdateInput) => {
          updates.push(update);
          return Promise.resolve(undefined);
        }),
      },
    },
    updates,
  };
}

describe('retention review job runner', () => {
  it('ACCESS_LOG_DISPOSAL job은 다음 due log가 있으면 같은 review job을 다시 예약한다', async () => {
    const now = new Date('2029-05-12T00:00:00.000Z');
    const nextDueAt = new Date('2029-06-01T00:00:00.000Z');
    const store = createAccessLogDisposalStore({ nextDueAt });

    const result = await retryDueRetentionReviewJobs(store.prisma as never, now, {});

    expect(result).toMatchObject({
      processedCount: 1,
      succeededCount: 1,
      reviewedCount: 2,
      minimizedCount: 2,
    });
    expect(store.prisma.$queryRawTyped).toHaveBeenCalledTimes(2);
    expect(store.updates[0]).toMatchObject({
      where: { id: 'review-access-log-disposal' },
      data: {
        status: 'PENDING',
        dueAt: nextDueAt,
        lastSucceededAt: now,
      },
    });
  });

  it('ACCESS_LOG_DISPOSAL job은 남은 due log가 없으면 성공 상태로 닫는다', async () => {
    const now = new Date('2029-05-12T00:00:00.000Z');
    const store = createAccessLogDisposalStore({ nextDueAt: null });

    await retryDueRetentionReviewJobs(store.prisma as never, now, {});

    expect(store.updates[0]).toMatchObject({
      where: { id: 'review-access-log-disposal' },
      data: {
        status: 'SUCCEEDED',
        lastSucceededAt: now,
      },
    });
  });

  it('ACCESS_LOG_DISPOSAL 밖 target은 원천 owner가 등록한 처리기로 넘기고 그 결과로 job을 닫는다', async () => {
    const now = new Date('2029-05-12T00:00:00.000Z');
    const store = createOwnerReviewJobStore('review-chat-1');
    const handler = vi.fn().mockResolvedValue({
      ok: true,
      reviewedCount: 3,
      minimizedCount: 1,
      rescheduleAt: null,
    });

    const result = await retryDueRetentionReviewJobs(store.prisma as never, now, {
      CHAT_IDENTITY_LINK: handler,
    });

    expect(handler).toHaveBeenCalledTimes(1);
    const [handlerInput] = handler.mock.calls[0] as [
      { prisma: unknown; job: { id: string; target: string }; now: Date },
    ];
    expect(handlerInput.prisma).toBe(store.prisma);
    expect(handlerInput.job).toMatchObject({ id: 'review-chat-1', target: 'CHAT_IDENTITY_LINK' });
    expect(handlerInput.now).toBe(now);
    expect(result).toMatchObject({
      processedCount: 1,
      succeededCount: 1,
      retryScheduledCount: 0,
      reviewedCount: 3,
      minimizedCount: 1,
    });
    expect(store.updates[0]).toMatchObject({
      where: { id: 'review-chat-1' },
      data: { status: 'SUCCEEDED', lastSucceededAt: now, lastErrorCode: null },
    });
  });

  it('처리기를 등록하지 않은 target은 RETENTION_REVIEW_HANDLER_MISSING으로 retry를 예약한다', async () => {
    const now = new Date('2029-05-12T00:00:00.000Z');
    const store = createOwnerReviewJobStore('review-chat-2');

    const result = await retryDueRetentionReviewJobs(store.prisma as never, now, {});

    expect(result).toMatchObject({ processedCount: 1, succeededCount: 0, retryScheduledCount: 1 });
    expect(store.updates[0]).toMatchObject({
      where: { id: 'review-chat-2' },
      data: { status: 'RETRY_SCHEDULED', lastErrorCode: 'RETENTION_REVIEW_HANDLER_MISSING' },
    });
  });

  it('review claim batch size를 안전 범위로 clamp한다', async () => {
    const now = new Date('2029-05-12T00:00:00.000Z');
    const store = createAccessLogDisposalStore({ nextDueAt: null });
    store.prisma.$queryRawTyped.mockReset().mockResolvedValue([]);

    await retryDueRetentionReviewJobs(store.prisma as never, now, {}, { batchSize: 10_000 });

    const calls = store.prisma.$queryRawTyped.mock.calls as Array<[unknown]>;
    const query = calls[0]?.[0] as { values?: unknown[] } | undefined;
    expect(query?.values?.at(-1)).toBe(100);
  });
});
