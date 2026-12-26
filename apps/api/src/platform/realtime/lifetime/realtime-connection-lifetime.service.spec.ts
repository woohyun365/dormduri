import { ACCOUNT_SESSION_END_CHANNEL } from '@repo/account-contract';
import { REALTIME_DISCONNECT_EVENT } from '@repo/shared/realtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeListenHandlers } from '../listen/realtime-listen.port.js';
import { RealtimeConnectionLifetimeModule } from './realtime-connection-lifetime.module.js';
import {
  REALTIME_CONNECTION_LIFETIME_SETTINGS,
  REALTIME_CONNECTION_TIMER_MAX_DELAY_MS,
  RealtimeConnectionLifetimeService,
} from './realtime-connection-lifetime.service.js';
import { RealtimeConnectionRegistry } from './realtime-connection-registry.service.js';
import type {
  RealtimeConnectionStanding,
  RealtimeConnectionStandingRequest,
  RealtimeConnectionStandingResult,
} from './realtime-connection-standing.port.js';

const RECHECK_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
// The database clock runs an hour behind this process: no timer may read the process clock.
const DATABASE_SKEW_MS = -60 * 60 * 1_000;

type Reason = Extract<RealtimeConnectionStanding, { open: false }>['reason'];

describe('RealtimeConnectionLifetimeService', () => {
  const metrics = {
    recordConnectionClosed: vi.fn(),
    recordConnectionJudgment: vi.fn(),
    recordConnectionRecheck: vi.fn(),
  };
  const unsubscribe = vi.fn();
  const warnings = vi.fn<(message: string) => void>();
  const judge =
    vi.fn<
      (
        requests: readonly RealtimeConnectionStandingRequest[],
      ) => Promise<RealtimeConnectionStandingResult>
    >();
  let registry: RealtimeConnectionRegistry;
  let service: RealtimeConnectionLifetimeService;
  let handlers: RealtimeListenHandlers;
  let channel: string;
  /** What the database would answer; a test changes it and then causes a judgment. */
  let ended: Map<string, Reason>;
  let expiry: Map<string, Date>;
  let nextReconsentAt: Date | null;
  let latestReconsentAt: Date | null;

  const databaseNow = () => new Date(Date.now() + DATABASE_SKEW_MS);
  const databaseTime = (offsetMs: number) => new Date(databaseNow().getTime() + offsetMs);

  function answer(
    requests: readonly RealtimeConnectionStandingRequest[],
  ): RealtimeConnectionStandingResult {
    const now = databaseNow();
    return {
      databaseNow: now,
      standings: requests.map(({ sessionId }) => {
        const expiresAt = expiry.get(sessionId) ?? new Date(now.getTime() + 60 * DAY_MS);
        const reason = expiresAt <= now ? 'SESSION_ENDED' : ended.get(sessionId);
        return reason
          ? { sessionId, open: false, reason }
          : { sessionId, open: true, expiresAt, reconsentEvaluatedThrough: latestReconsentAt };
      }),
      nextReconsentAt,
      incomplete: false,
    };
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    ended = new Map();
    expiry = new Map();
    nextReconsentAt = null;
    latestReconsentAt = null;
    judge.mockImplementation((requests) => Promise.resolve(answer(requests)));
    registry = new RealtimeConnectionRegistry();
    const listen = {
      channelName: (base: string) => `${base}@test`,
      subscribe: (name: string, subscriber: RealtimeListenHandlers) => {
        channel = name;
        handlers = subscriber;
        return Promise.resolve({ unsubscribe });
      },
    };
    service = new RealtimeConnectionLifetimeService(registry, { judge }, listen, metrics as never, {
      recheckIntervalMs: RECHECK_MS,
    });
    vi.spyOn(service['logger'], 'warn').mockImplementation(warnings);
    await service.onApplicationBootstrap();
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    vi.useRealTimers();
  });

  /** Lets the judgments that wait only for resolved promises finish. */
  const settle = () => vi.advanceTimersByTimeAsync(0);

  async function connect(sessionId: string, userId = `user-of-${sessionId}`) {
    const socket = { emit: vi.fn(), disconnect: vi.fn() };
    registry.register(socket, { id: userId, sessionId });
    await settle();
    return socket;
  }

  const signal = (userIds: string[]) => handlers.onNotification(JSON.stringify({ userIds }));
  const judgedSessions = () =>
    judge.mock.calls.map(([requests]) => requests.map(({ sessionId }) => sessionId));

  function expectClosed(
    socket: { emit: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> },
    reason: Reason,
  ) {
    expect(socket.emit).toHaveBeenCalledExactlyOnceWith(REALTIME_DISCONNECT_EVENT, { reason });
    expect(socket.disconnect).toHaveBeenCalledExactlyOnceWith(true);
    expect(socket.emit.mock.invocationCallOrder[0]).toBeLessThan(
      socket.disconnect.mock.invocationCallOrder[0] ?? 0,
    );
  }

  it('rechecks every 60 seconds in the module the application imports', () => {
    const { providers } = RealtimeConnectionLifetimeModule.register({ imports: [] });

    expect(providers).toContainEqual({
      provide: REALTIME_CONNECTION_LIFETIME_SETTINGS,
      useValue: { recheckIntervalMs: 60_000 },
    });
  });

  describe('session end signal', () => {
    it('listens on the schema channel, judges only the named members connected here and tells each socket why', async () => {
      const first = await connect('s-1', 'user-1');
      const second = await connect('s-1', 'user-1');
      const otherSession = await connect('s-2', 'user-1');
      const otherMember = await connect('s-3', 'user-2');
      judge.mockClear();
      ended.set('s-1', 'ACCOUNT_RESTRICTED');

      signal(['user-1', 'user-elsewhere']);
      await settle();

      expect(channel).toBe(`${ACCOUNT_SESSION_END_CHANNEL}@test`);
      expect(judgedSessions()).toEqual([['s-1', 's-2']]);
      expectClosed(first, 'ACCOUNT_RESTRICTED');
      expectClosed(second, 'ACCOUNT_RESTRICTED');
      expect(otherSession.disconnect).not.toHaveBeenCalled();
      expect(otherMember.disconnect).not.toHaveBeenCalled();
      expect(metrics.recordConnectionClosed.mock.calls).toEqual([
        ['ACCOUNT_RESTRICTED'],
        ['ACCOUNT_RESTRICTED'],
      ]);
      expect(metrics.recordConnectionJudgment).toHaveBeenLastCalledWith(
        'success',
        expect.any(Number),
      );
    });

    it('tells every namespace of one client before the first close takes their shared transport down', async () => {
      const chat = await connect('s-1', 'user-1');
      const notifications = await connect('s-1', 'user-1');
      // Socket.IO closes the transport for every namespace of the client, and the gateway then unregisters each.
      chat.disconnect.mockImplementation(() => registry.unregister(notifications));
      ended.set('s-1', 'SESSION_ENDED');

      signal(['user-1']);
      await settle();

      expectClosed(chat, 'SESSION_ENDED');
      expectClosed(notifications, 'SESSION_ENDED');
      expect(notifications.emit.mock.invocationCallOrder[0]).toBeLessThan(
        chat.disconnect.mock.invocationCallOrder[0] ?? 0,
      );
    });

    it('does not read the database for members without a connection here', async () => {
      signal(['user-elsewhere']);
      await settle();

      expect(judge).not.toHaveBeenCalled();
    });

    it('closes nothing that the database still lets in, whatever the signal says', async () => {
      const socket = await connect('s-1', 'user-1');

      signal(['user-1']);
      await settle();

      expect(socket.disconnect).not.toHaveBeenCalled();
    });

    it.each([
      ['text that is not JSON', 'marker-payload'],
      ['another shape', JSON.stringify({ userId: 'marker-payload' })],
      ['an extra key', JSON.stringify({ userIds: ['user-1'], reason: 'marker-payload' })],
      ['no member', JSON.stringify({ userIds: [] })],
    ])('drops %s and keeps it out of the log', async (_, payload) => {
      await connect('s-1', 'user-1');
      judge.mockClear();

      expect(() => handlers.onNotification(payload)).not.toThrow();
      await settle();

      expect(judge).not.toHaveBeenCalled();
      const logged = warnings.mock.calls.flat().join(' ');
      expect(logged).toContain('invalid payload');
      expect(logged).not.toContain('marker-payload');
    });

    it('judges again for a signal that arrives while a judgment of the same member runs', async () => {
      const socket = await connect('s-1', 'user-1');
      judge.mockClear();
      let finishFirst!: (result: RealtimeConnectionStandingResult) => void;
      // The first judgment read the database before the second write.
      const staleAnswer = answer([{ sessionId: 's-1', reconsentEvaluatedThrough: null }]);
      judge.mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)));

      signal(['user-1']);
      ended.set('s-1', 'SESSION_ENDED');
      signal(['user-1']);
      await settle();
      expectClosed(socket, 'SESSION_ENDED');

      finishFirst(staleAnswer);
      await settle();
      expect(judge).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(1); // The late answer arms no timer for the session that is gone.
    });

    it('closes a connection once when two judgments find its end', async () => {
      const socket = await connect('s-1', 'user-1');
      ended.set('s-1', 'SESSION_ENDED');

      signal(['user-1']);
      signal(['user-1']);
      await settle();

      expectClosed(socket, 'SESSION_ENDED');
      expect(metrics.recordConnectionClosed).toHaveBeenCalledOnce();
    });
  });

  describe('new connection', () => {
    it('is judged at once, so a session that ended after its ticket was consumed closes', async () => {
      ended.set('s-1', 'SESSION_ENDED');

      expectClosed(await connect('s-1'), 'SESSION_ENDED');
    });

    it('shares the next judgment with the connections that join while one runs', async () => {
      let finishFirst!: () => void;
      judge.mockImplementationOnce(async (requests) => {
        await new Promise<void>((resolve) => (finishFirst = resolve));
        return answer(requests);
      });

      await connect('s-1');
      await connect('s-2');
      await connect('s-3');
      expect(judgedSessions()).toEqual([['s-1']]);
      finishFirst();
      await settle();

      expect(judgedSessions()).toEqual([['s-1'], ['s-2', 's-3']]);
    });

    it('that joins a session during its judgment is not closed by that older answer', async () => {
      await connect('s-1', 'user-1');
      let finish!: () => void;
      judge.mockImplementationOnce(async (requests) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return {
          ...answer(requests),
          standings: [{ sessionId: 's-1', open: false, reason: 'RECONSENT_REQUIRED' }],
        };
      });
      signal(['user-1']);
      const joined = await connect('s-1', 'user-1');

      finish();
      await settle();

      expect(joined.disconnect).not.toHaveBeenCalled();
    });

    it('that left is not judged again', async () => {
      const socket = await connect('s-1', 'user-1');
      expect(registry.unregister(socket)).toBe(true);
      expect(registry.unregister(socket)).toBe(false);
      judge.mockClear();

      signal(['user-1']);
      await vi.advanceTimersByTimeAsync(RECHECK_MS);

      expect(judge).not.toHaveBeenCalled();
    });
  });

  describe('session expiry', () => {
    it('closes the connection when the database clock reaches it, before the recheck', async () => {
      expiry.set('s-1', databaseTime(30_000));
      const socket = await connect('s-1');

      await vi.advanceTimersByTimeAsync(29_999);
      expect(socket.disconnect).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expectClosed(socket, 'SESSION_ENDED');
    });

    it('waits again when the timer fired before the database clock reached it', async () => {
      const expiresAt = databaseTime(30_000);
      expiry.set('s-1', expiresAt);
      const socket = await connect('s-1');
      // This process runs 5 seconds faster than the database for the first firing.
      judge.mockImplementationOnce((requests) =>
        Promise.resolve({
          databaseNow: new Date(expiresAt.getTime() - 5_000),
          standings: requests.map(({ sessionId }) => ({
            sessionId,
            open: true as const,
            expiresAt,
            reconsentEvaluatedThrough: null,
          })),
          nextReconsentAt: null,
          incomplete: false,
        }),
      );

      await vi.advanceTimersByTimeAsync(30_000);
      expect(socket.disconnect).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5_000);

      expectClosed(socket, 'SESSION_ENDED');
    });

    it('cuts a wait longer than a Node.js timer takes, which would fire at once', async () => {
      const setTimer = vi.spyOn(globalThis, 'setTimeout');
      expiry.set('s-1', databaseTime(60 * DAY_MS));
      nextReconsentAt = databaseTime(90 * DAY_MS);

      await connect('s-1');

      expect(setTimer.mock.calls.map(([, delay]) => delay).filter((delay) => delay)).toEqual([
        REALTIME_CONNECTION_TIMER_MAX_DELAY_MS,
        REALTIME_CONNECTION_TIMER_MAX_DELAY_MS,
      ]);
      expect(REALTIME_CONNECTION_TIMER_MAX_DELAY_MS).toBe(2_147_483_647);
    });
  });

  describe('reconsent that takes effect', () => {
    it('judges every connection at that time and passes the time each one was judged against', async () => {
      nextReconsentAt = databaseTime(20_000);
      const effectiveAt = nextReconsentAt;
      const held = await connect('s-1');
      const free = await connect('s-2');
      judge.mockClear();

      await vi.advanceTimersByTimeAsync(19_999);
      expect(judge).not.toHaveBeenCalled();
      ended.set('s-1', 'RECONSENT_REQUIRED');
      latestReconsentAt = effectiveAt;
      nextReconsentAt = null;
      await vi.advanceTimersByTimeAsync(1);

      expect(judge).toHaveBeenCalledExactlyOnceWith([
        { sessionId: 's-1', reconsentEvaluatedThrough: null },
        { sessionId: 's-2', reconsentEvaluatedThrough: null },
      ]);
      expectClosed(held, 'RECONSENT_REQUIRED');
      expect(free.disconnect).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(RECHECK_MS);
      expect(judge).toHaveBeenLastCalledWith([
        { sessionId: 's-2', reconsentEvaluatedThrough: effectiveAt },
      ]);
    });
  });

  describe('recheck', () => {
    it('closes within the interval a session that ended without a signal', async () => {
      const socket = await connect('s-1');
      ended.set('s-1', 'ACCOUNT_RESTRICTED');

      await vi.advanceTimersByTimeAsync(RECHECK_MS);

      expectClosed(socket, 'ACCOUNT_RESTRICTED');
    });

    it('is timed apart from the judgments that events start', async () => {
      await connect('s-1', 'user-1');
      signal(['user-1']);
      await settle();
      expect(metrics.recordConnectionJudgment).toHaveBeenCalledTimes(2);
      expect(metrics.recordConnectionRecheck).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(RECHECK_MS);
      judge.mockRejectedValueOnce(new TypeError('unavailable'));
      await vi.advanceTimersByTimeAsync(RECHECK_MS);

      expect(metrics.recordConnectionRecheck.mock.calls).toEqual([
        ['success', expect.any(Number)],
        ['failure', expect.any(Number)],
      ]);
      expect(metrics.recordConnectionJudgment).toHaveBeenCalledTimes(2);
    });

    it('runs when the LISTEN connection is back, since the signals sent meanwhile are lost', async () => {
      const socket = await connect('s-1');
      ended.set('s-1', 'SESSION_ENDED');

      handlers.onReconnected?.();
      await settle();

      expectClosed(socket, 'SESSION_ENDED');
    });

    it('runs one at a time and once more for all requests that came meanwhile', async () => {
      await connect('s-1');
      judge.mockClear();
      let finishFirst!: () => void;
      judge.mockImplementationOnce(async (requests) => {
        await new Promise<void>((resolve) => (finishFirst = resolve));
        return answer(requests);
      });

      handlers.onReconnected?.();
      handlers.onReconnected?.();
      handlers.onReconnected?.();
      await settle();
      expect(judge).toHaveBeenCalledOnce();
      finishFirst();
      await settle();

      expect(judge).toHaveBeenCalledTimes(2);
    });

    it('keeps the connections when the database fails and closes them at the next recheck', async () => {
      const socket = await connect('s-1', 'user-1');
      ended.set('s-1', 'SESSION_ENDED');
      judge.mockRejectedValueOnce(new TypeError('marker-connection-string'));

      signal(['user-1']);
      await settle();
      expect(socket.disconnect).not.toHaveBeenCalled();
      expect(metrics.recordConnectionJudgment).toHaveBeenLastCalledWith(
        'failure',
        expect.any(Number),
      );
      const logged = warnings.mock.calls.flat().join(' ');
      expect(logged).toContain('errorType=TypeError');
      expect(logged).not.toContain('marker-connection-string');

      await vi.advanceTimersByTimeAsync(RECHECK_MS);
      expectClosed(socket, 'SESSION_ENDED');
    });

    it('counts a judgment that kept a stored reconsent gate as partial', async () => {
      judge.mockImplementationOnce((requests) =>
        Promise.resolve({ ...answer(requests), incomplete: true }),
      );

      await connect('s-1');

      expect(metrics.recordConnectionJudgment).toHaveBeenCalledExactlyOnceWith(
        'partial',
        expect.any(Number),
      );
    });
  });

  describe('shutdown', () => {
    it('unsubscribes, clears every timer and waits for the judgment that runs, without closing sockets after it', async () => {
      expiry.set('s-1', databaseTime(30_000));
      nextReconsentAt = databaseTime(20_000);
      const socket = await connect('s-1', 'user-1');
      ended.set('s-1', 'SESSION_ENDED');
      let finish!: () => void;
      judge.mockImplementationOnce(async (requests) => {
        await new Promise<void>((resolve) => (finish = resolve));
        return answer(requests);
      });
      signal(['user-1']);
      let stopped = false;

      const stopping = service.onModuleDestroy().then(() => (stopped = true));
      await settle();
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      expect(stopped).toBe(false);
      finish();
      await stopping;

      expect(socket.disconnect).not.toHaveBeenCalled();
      judge.mockClear();
      signal(['user-1']);
      await connect('s-2');
      expect(judge).not.toHaveBeenCalled();
    });
  });
});
