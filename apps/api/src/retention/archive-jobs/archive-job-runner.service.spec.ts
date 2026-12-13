import { describe, expect, it, vi } from 'vitest';
import { retryDueArchiveJobs } from './archive-job-runner.service.js';
import { createDeletionArchiveJobsTx } from './create-deletion-archive-jobs.command.js';

type ArchiveJobUpdateInput = { where: { id: string }; data: Record<string, unknown> };
type CreatedArchiveJob = { target: string };

// Source row transformations belong to the owner modules' registered handlers (their specs cover them);
// these cases cover the runner's dispatch and job state transitions with stand-in handlers.
describe('archive job owner', () => {
  function createArchiveJobStore(job: {
    id: string;
    manualReviewRequired?: boolean;
    attemptCount?: number;
    maxAttempts?: number;
    target?:
      | 'THREAD_RETENTION'
      | 'NICKNAME_AUDIT'
      | 'ACADEMIC_IDENTITY_AUDIT'
      | 'SEASON_PROFILE_HISTORY'
      | 'MATCH_HISTORY';
  }) {
    const updates: ArchiveJobUpdateInput[] = [];
    const dueJob = {
      id: job.id,
      target: job.target ?? 'THREAD_RETENTION',
      status: 'PENDING',
      retainedIdentityId: 'retained-1',
      userId: 'user-1',
      seasonId: null,
      participantId: null,
      matchHistoryEntryId: null,
      threadId: 'thread-1',
      attemptCount: job.attemptCount ?? 0,
      maxAttempts: job.maxAttempts ?? 5,
      nextRunAt: new Date('2026-05-13T00:00:00.000Z'),
      lastErrorCode: null,
      manualReviewRequired: job.manualReviewRequired ?? false,
      payload: {
        schemaVersion: 1,
        identityReviewAfter: '2028-05-12T00:00:00.000Z',
      },
    };

    return {
      updates,
      dueJob,
      prisma: {
        $queryRawTyped: vi.fn().mockResolvedValue([dueJob]),
        archiveJob: {
          update: vi.fn().mockImplementation((input: ArchiveJobUpdateInput) => {
            updates.push(input);
            return Promise.resolve(undefined);
          }),
        },
      },
    };
  }

  it('등록된 처리기가 성공하면 archive job을 성공 처리하고 처리기에 job·시각·vault option을 넘긴다', async () => {
    const now = new Date('2026-05-13T00:00:00.000Z');
    const store = createArchiveJobStore({ id: 'job-success' });
    const handlers = { THREAD_RETENTION: vi.fn().mockResolvedValue({ ok: true }) };
    const retainedVaultOptions = { keyring: undefined };

    const result = await retryDueArchiveJobs(
      store.prisma as never,
      now,
      handlers,
      retainedVaultOptions,
    );

    expect(result).toMatchObject({
      processedCount: 1,
      succeededCount: 1,
      retryScheduledCount: 0,
      manualReviewCount: 0,
    });
    expect(handlers.THREAD_RETENTION).toHaveBeenCalledWith({
      prisma: store.prisma,
      job: store.dueJob,
      now,
      retainedVaultOptions,
    });
    expect(store.updates[0]).toMatchObject({
      where: { id: 'job-success' },
      data: {
        status: 'SUCCEEDED',
        attemptCount: 1,
        lastAttemptAt: now,
        lastSucceededAt: now,
      },
    });
  });

  it('처리기가 대기 조건을 돌려주면 retry를 소비하지 않고 대기 상태로 돌린다', async () => {
    const now = new Date('2026-05-13T00:00:00.000Z');
    const store = createArchiveJobStore({ id: 'job-thread-waiting', target: 'THREAD_RETENTION' });
    const handlers = {
      THREAD_RETENTION: vi
        .fn()
        .mockResolvedValue({ ok: false, waitingCondition: true, errorCode: 'THREAD_NOT_ARCHIVED' }),
    };

    const result = await retryDueArchiveJobs(store.prisma as never, now, handlers);

    expect(result).toMatchObject({
      processedCount: 1,
      waitingConditionCount: 1,
      succeededCount: 0,
      retryScheduledCount: 0,
      manualReviewCount: 0,
    });
    expect(store.updates[0]).toMatchObject({
      where: { id: 'job-thread-waiting' },
      data: {
        status: 'WAITING_CONDITION',
        lastErrorCode: 'THREAD_NOT_ARCHIVED',
        manualReviewRequired: false,
      },
    });
  });

  it('처리기가 등록되지 않은 target은 ARCHIVE_HANDLER_MISSING으로 retry를 예약한다', async () => {
    const now = new Date('2026-05-13T00:00:00.000Z');
    const store = createArchiveJobStore({ id: 'job-unregistered', target: 'MATCH_HISTORY' });

    const result = await retryDueArchiveJobs(store.prisma as never, now, {});

    expect(result).toMatchObject({ processedCount: 1, retryScheduledCount: 1, succeededCount: 0 });
    expect(store.updates[0]).toMatchObject({
      where: { id: 'job-unregistered' },
      data: {
        status: 'RETRY_SCHEDULED',
        attemptCount: 1,
        lastErrorCode: 'ARCHIVE_HANDLER_MISSING',
      },
    });
  });

  it('manualReviewRequired job은 재시도하지 않고 수동 검토로 고정한다', async () => {
    const now = new Date('2026-05-13T00:00:00.000Z');
    const store = createArchiveJobStore({ id: 'job-manual', manualReviewRequired: true });

    const handlers = { THREAD_RETENTION: vi.fn() };

    const result = await retryDueArchiveJobs(store.prisma as never, now, handlers);

    expect(result.manualReviewCount).toBe(1);
    expect(store.updates[0]).toMatchObject({
      where: { id: 'job-manual' },
      data: {
        status: 'FAILED_MANUAL_REVIEW',
        manualReviewRequired: true,
        lastErrorCode: 'MANUAL_REVIEW_REQUIRED',
      },
    });
    expect(handlers.THREAD_RETENTION).not.toHaveBeenCalled();
  });

  it('계정 삭제 archive job은 retained identity marker target 없이 payload transformation target만 만든다', async () => {
    const created: CreatedArchiveJob[] = [];
    const tx = {
      seasonParticipant: {
        findMany: vi.fn().mockResolvedValue([{ id: 'participant-1', seasonId: 'season-1' }]),
      },
      seasonParticipantProfileHistory: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ participantId: 'participant-1', seasonId: 'season-1' }]),
      },
      seasonMatchHistoryEntry: {
        findMany: vi.fn().mockResolvedValue([{ id: 'match-history-1', seasonId: 'season-1' }]),
      },
      conversationThread: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'thread-1', seasonId: 'season-1', status: 'ARCHIVED' },
          { id: 'thread-2', seasonId: 'season-1', status: 'READ_ONLY' },
        ]),
      },
      userDisplayIdentityNicknameChangeEvent: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      userAcademicIdentityChangeEvent: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      archiveJob: {
        createMany: vi.fn().mockImplementation(({ data }: { data: CreatedArchiveJob[] }) => {
          created.push(...data);
          return Promise.resolve({ count: data.length });
        }),
      },
    };

    const result = await createDeletionArchiveJobsTx(tx as never, {
      retainedIdentityId: 'retained-1',
      userId: 'user-1',
      deletedAt: new Date('2026-05-13T00:00:00.000Z'),
      authSubjectKey: 'v1:subject-hmac',
    });

    expect(result).toEqual({ createdCount: 7 });
    expect(created.map((job) => job.target).sort()).toEqual([
      'ACADEMIC_IDENTITY_AUDIT',
      'AUTH_SECURITY_RECORD',
      'MATCH_HISTORY',
      'NICKNAME_AUDIT',
      'SEASON_PROFILE_HISTORY',
      'THREAD_RETENTION',
      'THREAD_RETENTION',
    ]);
  });
});
