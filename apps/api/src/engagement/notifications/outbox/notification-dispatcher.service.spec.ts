import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { Logger } from '@nestjs/common';
import { NotificationOutboxDispatcherService } from './notification-dispatcher.service.js';
import { NotificationSubjectReaders } from '../mappers/notification-subject-readers.js';
import type { RealtimeListenHandlers } from '#platform/realtime/listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '#platform/realtime/observability/realtime.metrics.js';

type PublisherMock = {
  isBound: Mock<() => boolean>;
  publishNotificationCreated: Mock<
    (arg0: { recipientUserId: string; event: Record<string, unknown> }) => void
  >;
};

type NotificationOutboxUpdateCall = [
  {
    where: { id: string };
    data: {
      status?: string;
      lastError?: string;
    };
  },
];

function createSettings(overrides: Partial<Record<string, number | boolean>> = {}) {
  return {
    dispatcherEnabled: false,
    dispatcherIntervalMs: 1_000,
    dispatcherBatchSize: 50,
    dispatcherClaimLeaseMs: 30_000,
    dispatcherRetryBaseMs: 1_000,
    dispatcherRetryMaxMs: 60_000,
    ...overrides,
  };
}

function createListenMock() {
  const subscribed: Array<{ channel: string; handlers: RealtimeListenHandlers }> = [];
  const unsubscribe = vi.fn().mockResolvedValue(undefined);
  return {
    channelName: vi.fn((base: string) => `${base}@test`),
    subscribe: vi.fn((channel: string, handlers: RealtimeListenHandlers) => {
      subscribed.push({ channel, handlers });
      return Promise.resolve({ unsubscribe });
    }),
    subscribed,
    unsubscribe,
  };
}

function createPrismaMock(notificationPayload?: unknown) {
  const now = new Date('2026-06-02T00:00:00.000Z');
  return {
    getDatabaseNow: vi.fn().mockResolvedValue(now),
    $queryRawTyped: vi.fn().mockResolvedValue([
      {
        id: 'notification-event-1',
        notificationId: 'notification-1',
        createdAt: now,
        publishAttempts: 1,
      },
    ]),
    userNotification: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'notification-1',
          recipientUserId: 'user-b',
          kind: 'CHAT_THREAD_CREATED',
          actorType: 'USER',
          targetType: 'CHAT_THREAD',
          targetId: 'thread-1',
          payload: notificationPayload ?? { occurredAt: now.toISOString() },
          readAt: null,
          createdAt: now,
          actor: { deletedAt: null, displayIdentity: { nickname: '보낸 회원' } },
        },
      ]),
    },
    notificationOutboxEvent: {
      update: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
}

function createJobLock() {
  const listeners: (() => void)[] = [];
  const lock = {
    held: true,
    canStart: () => lock.held,
    track: () => undefined,
    join: (onAcquired: () => void) => void listeners.push(onAcquired),
    acquire: () => {
      lock.held = true;
      for (const listener of listeners) listener();
    },
  };
  return lock;
}

describe('NotificationOutboxDispatcherService', () => {
  let jobLock = createJobLock();

  beforeEach(() => {
    jobLock = createJobLock();
  });

  function createFixture(
    dispatcherEnabled = false,
    backgroundJobMetrics?: {
      recordSucceeded: ReturnType<typeof vi.fn>;
      recordFailed: ReturnType<typeof vi.fn>;
    },
    settings: Parameters<typeof createSettings>[0] = {},
  ) {
    const prisma = createPrismaMock();
    const publisher: PublisherMock = {
      isBound: vi.fn(() => true),
      publishNotificationCreated: vi.fn(),
    };
    const listen = createListenMock();
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings({ dispatcherEnabled, ...settings }),
      listen,
      new NotificationSubjectReaders(),
      jobLock as never,
      new RealtimeMetricsService(),
      backgroundJobMetrics as never,
    );
    return { dispatcher, prisma, publisher, listen };
  }

  it.each([
    ['성공', 'ok', 'recordSucceeded'],
    ['실패', 'reject', 'recordFailed'],
    ['publisher 미연결', 'unbound', null],
  ] as const)(
    '예약 tick %s는 공통 작업 metric(notification_dispatcher)에 그대로 기록한다',
    async (_label, scenario, expected) => {
      vi.useFakeTimers();
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const backgroundJobMetrics = { recordSucceeded: vi.fn(), recordFailed: vi.fn() };
      const { dispatcher, prisma, publisher } = createFixture(true, backgroundJobMetrics);
      if (scenario === 'reject')
        prisma.$queryRawTyped.mockRejectedValueOnce(new Error('claim unavailable'));
      if (scenario === 'unbound') publisher.isBound.mockReturnValue(false);
      try {
        dispatcher.onApplicationBootstrap();
        await vi.advanceTimersByTimeAsync(1_000);

        for (const name of ['recordSucceeded', 'recordFailed'] as const) {
          if (name === expected) {
            expect(backgroundJobMetrics[name]).toHaveBeenCalledExactlyOnceWith(
              'notification_dispatcher',
            );
          } else {
            expect(backgroundJobMetrics[name]).not.toHaveBeenCalled();
          }
        }
      } finally {
        await dispatcher.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        warn.mockRestore();
      }
    },
  );

  it.each([true, false])(
    'enabled=%s에 따라 timer를 등록하고 destroy 뒤에는 실행하지 않는다',
    async (enabled) => {
      vi.useFakeTimers();
      const { dispatcher, prisma, publisher } = createFixture(enabled);
      try {
        dispatcher.onApplicationBootstrap();
        expect(vi.getTimerCount()).toBe(enabled ? 1 : 0);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(enabled ? 1 : 0);
        expect(publisher.publishNotificationCreated).toHaveBeenCalledTimes(enabled ? 1 : 0);
        await dispatcher.onModuleDestroy();
        expect(vi.getTimerCount()).toBe(0);
        await vi.advanceTimersByTimeAsync(2_000);
        expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(enabled ? 1 : 0);
      } finally {
        await dispatcher.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
      }
    },
  );

  it.each(['clock', 'claim'] as const)(
    '%s 초기 실패 뒤 다음 timer tick은 다시 claim/publish한다',
    async (failurePoint) => {
      vi.useFakeTimers();
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { dispatcher, prisma, publisher } = createFixture(true);
      const error = new Error(`${failurePoint} unavailable`);
      if (failurePoint === 'clock') prisma.getDatabaseNow.mockRejectedValueOnce(error);
      else prisma.$queryRawTyped.mockRejectedValueOnce(error);
      try {
        dispatcher.onApplicationBootstrap();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(warn).toHaveBeenCalledOnce();
        expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(failurePoint === 'clock' ? 0 : 1);
        expect(publisher.publishNotificationCreated).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1_000);
        expect(prisma.getDatabaseNow).toHaveBeenCalledTimes(2);
        expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(failurePoint === 'clock' ? 1 : 2);
        expect(publisher.publishNotificationCreated).toHaveBeenCalledOnce();
        expect(prisma.notificationOutboxEvent.deleteMany.mock.calls).toEqual([
          [{ where: { id: 'notification-event-1' } }],
        ]);
        expect(warn).toHaveBeenCalledOnce();
      } finally {
        await dispatcher.onModuleDestroy();
        vi.clearAllTimers();
        vi.useRealTimers();
        warn.mockRestore();
      }
    },
  );

  it('pending claim 중에는 두 번째 claim을 시작하지 않고 완료 뒤에는 다시 dispatch한다', async () => {
    const { dispatcher, prisma, publisher } = createFixture();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    prisma.$queryRawTyped.mockImplementationOnce(async () => {
      await pending;
      return [];
    });
    const now = new Date('2026-06-02T00:00:00.000Z');
    const first = dispatcher.dispatchOnce(now);
    try {
      expect(prisma.$queryRawTyped).toHaveBeenCalledOnce();
      await expect(dispatcher.dispatchOnce(now)).resolves.toEqual({
        claimedCount: 0,
        publishedCount: 0,
        failedCount: 0,
        skippedReason: null,
      });
      expect(prisma.$queryRawTyped).toHaveBeenCalledOnce();
      expect(publisher.publishNotificationCreated).not.toHaveBeenCalled();
      release();
      await expect(first).resolves.toMatchObject({ claimedCount: 0 });
      await expect(dispatcher.dispatchOnce(now)).resolves.toMatchObject({ publishedCount: 1 });
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);
      expect(publisher.publishNotificationCreated).toHaveBeenCalledOnce();
    } finally {
      release();
      await Promise.allSettled([first]);
      await dispatcher.onModuleDestroy();
    }
  });

  it('publisher가 unbound이면 claim하지 않고 skip한다', async () => {
    const prisma = createPrismaMock();
    const metrics = new RealtimeMetricsService();
    const now = new Date('2026-06-02T00:00:00.000Z');
    const publisher: PublisherMock = {
      isBound: vi.fn(() => false),
      publishNotificationCreated:
        vi.fn<(arg0: { recipientUserId: string; event: Record<string, unknown> }) => void>(),
    };
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings(),
      createListenMock(),
      new NotificationSubjectReaders(),
      jobLock as never,
      metrics,
    );

    await expect(dispatcher.dispatchOnce(now)).resolves.toEqual({
      claimedCount: 0,
      publishedCount: 0,
      failedCount: 0,
      skippedReason: 'PUBLISHER_UNBOUND',
    });
    expect(prisma.$queryRawTyped).not.toHaveBeenCalled();
    expect(metrics.snapshot().dispatchers.notification).toMatchObject({
      totalSkippedPublisherUnbound: 1,
      lastSkippedReason: 'PUBLISHER_UNBOUND',
      lastRunAt: now.toISOString(),
    });
  });

  it('claim된 notification.created를 recipient user room publisher에 전달하고 대기열 행을 지운다', async () => {
    const prisma = createPrismaMock();
    const metrics = new RealtimeMetricsService();
    const publisher: PublisherMock = {
      isBound: vi.fn(() => true),
      publishNotificationCreated:
        vi.fn<(arg0: { recipientUserId: string; event: Record<string, unknown> }) => void>(),
    };
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings(),
      createListenMock(),
      new NotificationSubjectReaders(),
      jobLock as never,
      metrics,
    );

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({
      claimedCount: 1,
      publishedCount: 1,
      failedCount: 0,
    });
    const [publishCall] = publisher.publishNotificationCreated.mock.calls;
    expect(publishCall?.[0].recipientUserId).toBe('user-b');
    expect(publishCall?.[0].event).toMatchObject({
      schemaVersion: 2,
      eventType: 'notification.created',
      eventId: 'notification-event-1',
      payload: {
        notification: {
          id: 'notification-1',
          target: { type: 'CHAT_THREAD', id: 'thread-1' },
          sender: { type: 'USER', displayName: '보낸 회원' },
        },
      },
    });

    expect(prisma.notificationOutboxEvent.deleteMany.mock.calls).toEqual([
      [{ where: { id: 'notification-event-1' } }],
    ]);
    expect(prisma.notificationOutboxEvent.update).not.toHaveBeenCalled();
    expect(metrics.snapshot().dispatchers.notification).toMatchObject({
      totalClaimed: 1,
      totalPublished: 1,
      totalFailed: 0,
    });
  });

  it.each([
    [1, 60_000, 1_000],
    [6, 60_000, 32_000],
    [7, 60_000, 60_000],
    [9, 3_600_000, 256_000],
    [20, 3_600_000, 256_000],
  ])(
    '%i번째 시도가 실패하면(상한 %ims) %ims 뒤에 다시 시도한다',
    async (publishAttempts, dispatcherRetryMaxMs, delayMs) => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { dispatcher, prisma, publisher } = createFixture(false, undefined, {
        dispatcherRetryMaxMs,
      });
      const claimedAt = new Date('2026-06-02T00:00:00.000Z');
      prisma.$queryRawTyped.mockResolvedValueOnce([
        {
          id: 'notification-event-1',
          notificationId: 'notification-1',
          createdAt: claimedAt,
          publishAttempts,
        },
      ]);
      publisher.publishNotificationCreated.mockImplementationOnce(() => {
        throw new Error('socket publish failed');
      });
      try {
        await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({ failedCount: 1 });
        expect(prisma.notificationOutboxEvent.update).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            data: expect.objectContaining({
              availableAt: new Date(claimedAt.getTime() + delayMs),
            }),
          }),
        );
      } finally {
        warn.mockRestore();
      }
    },
  );

  it('unsafe payload는 publisher 호출 없이 failed/backoff로 전이한다', async () => {
    const metrics = new RealtimeMetricsService();
    const prisma = createPrismaMock({
      occurredAt: '2026-06-02T00:00:00.000Z',
      retainedOriginalBody: '금지 payload',
    });
    const publisher: PublisherMock = {
      isBound: vi.fn(() => true),
      publishNotificationCreated:
        vi.fn<(arg0: { recipientUserId: string; event: Record<string, unknown> }) => void>(),
    };
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings(),
      createListenMock(),
      new NotificationSubjectReaders(),
      jobLock as never,
      metrics,
    );

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({
      claimedCount: 1,
      publishedCount: 0,
      failedCount: 1,
    });
    expect(publisher.publishNotificationCreated).not.toHaveBeenCalled();
    const [failedUpdateCall] = prisma.notificationOutboxEvent.update.mock
      .calls as NotificationOutboxUpdateCall[];
    expect(failedUpdateCall?.[0].where).toEqual({ id: 'notification-event-1' });
    expect(failedUpdateCall?.[0].data.status).toBe('FAILED');
    expect(typeof failedUpdateCall?.[0].data.lastError).toBe('string');
    expect(metrics.snapshot().dispatchers.notification.totalFailed).toBe(1);
    expect(metrics.snapshot().publishFailures).toBe(1);
  });

  it('알림 묶음 읽기가 실패하면 publisher 호출 없이 claim한 사건마다 failed/backoff로 전이한다', async () => {
    const metrics = new RealtimeMetricsService();
    const prisma = createPrismaMock();
    prisma.userNotification.findMany.mockRejectedValueOnce(new Error('read unavailable'));
    const publisher: PublisherMock = {
      isBound: vi.fn(() => true),
      publishNotificationCreated:
        vi.fn<(arg0: { recipientUserId: string; event: Record<string, unknown> }) => void>(),
    };
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings(),
      createListenMock(),
      new NotificationSubjectReaders(),
      jobLock as never,
      metrics,
    );

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({
      claimedCount: 1,
      publishedCount: 0,
      failedCount: 1,
    });
    expect(publisher.publishNotificationCreated).not.toHaveBeenCalled();
    expect(prisma.notificationOutboxEvent.deleteMany).not.toHaveBeenCalled();
    const [failedUpdateCall] = prisma.notificationOutboxEvent.update.mock
      .calls as NotificationOutboxUpdateCall[];
    expect(failedUpdateCall?.[0].where).toEqual({ id: 'notification-event-1' });
    expect(failedUpdateCall?.[0].data.status).toBe('FAILED');
    expect(metrics.snapshot().dispatchers.notification.totalFailed).toBe(1);
    expect(metrics.snapshot().publishFailures).toBe(1);
  });

  it('실패 표시 전에 대기열 행이 사라졌어도 묶음의 남은 사건을 이어서 발행한다', async () => {
    const claimedAt = new Date('2026-06-02T00:00:00.000Z');
    const metrics = new RealtimeMetricsService();
    const prisma = createPrismaMock();
    prisma.$queryRawTyped.mockResolvedValueOnce([
      {
        id: 'notification-event-1',
        notificationId: 'notification-1',
        createdAt: claimedAt,
        publishAttempts: 1,
      },
      {
        id: 'notification-event-2',
        notificationId: 'notification-2',
        createdAt: claimedAt,
        publishAttempts: 1,
      },
    ]);
    prisma.userNotification.findMany.mockResolvedValueOnce(
      ['notification-1', 'notification-2'].map((id, index) => ({
        id,
        recipientUserId: 'user-b',
        kind: 'CHAT_THREAD_CREATED',
        actorType: 'USER',
        targetType: 'CHAT_THREAD',
        targetId: `thread-${index + 1}`,
        payload: { occurredAt: claimedAt.toISOString() },
        readAt: null,
        createdAt: claimedAt,
        actor: { deletedAt: null, displayIdentity: { nickname: '보낸 회원' } },
      })),
    );
    // The notification went after the claim, and its outbox row with it.
    prisma.notificationOutboxEvent.update.mockRejectedValueOnce(
      Object.assign(new Error('Record to update not found.'), { code: 'P2025' }),
    );
    const publisher: PublisherMock = {
      isBound: vi.fn(() => true),
      publishNotificationCreated: vi
        .fn<(arg0: { recipientUserId: string; event: Record<string, unknown> }) => void>()
        .mockImplementationOnce(() => {
          throw new Error('publish unavailable');
        }),
    };
    const dispatcher = new NotificationOutboxDispatcherService(
      prisma as never,
      publisher,
      createSettings(),
      createListenMock(),
      new NotificationSubjectReaders(),
      jobLock as never,
      metrics,
    );

    await expect(dispatcher.dispatchOnce()).resolves.toMatchObject({
      claimedCount: 2,
      publishedCount: 1,
      failedCount: 1,
    });
    expect(publisher.publishNotificationCreated).toHaveBeenCalledTimes(2);
    expect(prisma.notificationOutboxEvent.deleteMany.mock.calls).toEqual([
      [{ where: { id: 'notification-event-2' } }],
    ]);
    expect(metrics.snapshot().dispatchers.notification).toMatchObject({
      totalClaimed: 2,
      totalPublished: 1,
      totalFailed: 1,
    });
  });

  describe('database signal', () => {
    const flush = () => vi.advanceTimersByTimeAsync(0);

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it('신호와 LISTEN 다시 붙음은 안전망 주기를 기다리지 않고 claim한다', async () => {
      const { dispatcher, prisma, listen } = createFixture(true, undefined, {
        dispatcherIntervalMs: 20_000,
      });
      dispatcher.onApplicationBootstrap();
      await flush();
      expect(listen.subscribed.map(({ channel }) => channel)).toEqual(['notification_outbox@test']);
      expect(prisma.$queryRawTyped).not.toHaveBeenCalled();

      listen.subscribed[0]!.handlers.onNotification('wake');
      await flush();
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(1);

      listen.subscribed[0]!.handlers.onReconnected?.();
      await flush();
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);

      await vi.advanceTimersByTimeAsync(20_000);
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(3);
      await dispatcher.onModuleDestroy();
    });

    it('진행 중 들어온 신호들은 버리지 않고 그 dispatch 직후 한 번만 더 claim한다', async () => {
      const { dispatcher, prisma, publisher, listen } = createFixture(true);
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      prisma.$queryRawTyped.mockImplementationOnce(async () => {
        await pending;
        return [];
      });
      dispatcher.onApplicationBootstrap();
      const { handlers } = listen.subscribed[0]!;
      handlers.onNotification('wake');
      await flush();
      handlers.onNotification('wake');
      handlers.onNotification('wake');
      await flush();
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(1);

      release();
      await flush();
      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);
      expect(publisher.publishNotificationCreated).toHaveBeenCalledOnce();
      await dispatcher.onModuleDestroy();
    });

    it('claim이 batch를 채우면 덜 찰 때까지 이어서 claim하고 한 번의 작업으로 기록한다', async () => {
      const backgroundJobMetrics = { recordSucceeded: vi.fn(), recordFailed: vi.fn() };
      const { dispatcher, prisma, publisher, listen } = createFixture(true, backgroundJobMetrics, {
        dispatcherBatchSize: 1,
      });
      const [row] = (await prisma.$queryRawTyped()) as unknown[];
      prisma.$queryRawTyped.mockReset();
      prisma.$queryRawTyped
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([row])
        .mockResolvedValue([]);
      dispatcher.onApplicationBootstrap();
      listen.subscribed[0]!.handlers.onNotification('wake');
      await flush();

      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(3);
      expect(publisher.publishNotificationCreated).toHaveBeenCalledTimes(2);
      expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledOnce();
      await dispatcher.onModuleDestroy();
    });

    it('batch 설정이 claim 상한보다 커도 상한만큼 찬 claim 뒤에 이어서 claim한다', async () => {
      const { dispatcher, prisma, listen } = createFixture(true, undefined, {
        dispatcherBatchSize: 200,
      });
      const [row] = (await prisma.$queryRawTyped()) as unknown[];
      prisma.$queryRawTyped.mockReset();
      prisma.$queryRawTyped
        .mockResolvedValueOnce(Array.from({ length: 100 }, () => row))
        .mockResolvedValue([]);
      dispatcher.onApplicationBootstrap();
      listen.subscribed[0]!.handlers.onNotification('wake');
      await vi.advanceTimersByTimeAsync(0);

      await vi.waitFor(() => expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2));
      await dispatcher.onModuleDestroy();
    });

    it('dispatch가 실패해도 그 사이 온 신호는 안전망을 기다리지 않고 다시 claim한다', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const backgroundJobMetrics = { recordSucceeded: vi.fn(), recordFailed: vi.fn() };
      const { dispatcher, prisma, publisher, listen } = createFixture(true, backgroundJobMetrics);
      let fail!: (error: Error) => void;
      prisma.$queryRawTyped.mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      );
      dispatcher.onApplicationBootstrap();
      const { handlers } = listen.subscribed[0]!;
      handlers.onNotification('wake');
      await flush();
      handlers.onNotification('wake');
      fail(new Error('claim unavailable'));
      await flush();

      expect(prisma.$queryRawTyped).toHaveBeenCalledTimes(2);
      expect(publisher.publishNotificationCreated).toHaveBeenCalledOnce();
      expect(backgroundJobMetrics.recordFailed).toHaveBeenCalledOnce();
      expect(backgroundJobMetrics.recordSucceeded).toHaveBeenCalledOnce();
      await dispatcher.onModuleDestroy();
      warn.mockRestore();
    });

    it('꺼진 dispatcher는 구독하지 않고, 멈춘 뒤에는 구독을 풀고 신호에 claim하지 않는다', async () => {
      const off = createFixture(false);
      off.dispatcher.onApplicationBootstrap();
      expect(off.listen.subscribe).not.toHaveBeenCalled();

      const { dispatcher, prisma, listen } = createFixture(true);
      dispatcher.onApplicationBootstrap();
      await dispatcher.onModuleDestroy();
      expect(listen.unsubscribe).toHaveBeenCalledOnce();
      listen.subscribed[0]!.handlers.onNotification('wake');
      await flush();
      expect(prisma.$queryRawTyped).not.toHaveBeenCalled();
    });

    it('구독이 실패해도 안전망 주기로 계속 발행한다', async () => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { dispatcher, publisher, listen } = createFixture(true);
      listen.subscribe.mockRejectedValueOnce(new Error('listen unavailable'));
      dispatcher.onApplicationBootstrap();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(publisher.publishNotificationCreated).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledOnce();
      await dispatcher.onModuleDestroy();
      warn.mockRestore();
    });
  });
});
