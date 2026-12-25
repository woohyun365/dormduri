import { EventEmitter } from 'node:events';
import type { ConfigType } from '@nestjs/config';
import { ACCOUNT_SESSION_END_CHANNEL } from '@repo/account-contract';
import { accountSessionEndChannel } from '@repo/account-data-access';
import {
  NOTIFICATION_OUTBOX_CHANNEL_BASE,
  notificationOutboxChannel,
} from '@repo/notifications-data-access';
import type { ClientConfig, Notification } from 'pg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type databaseConfig from '../../platform/database/database.config.js';
import { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import {
  REALTIME_LISTEN_PING_INTERVAL_MS,
  REALTIME_LISTEN_PING_TIMEOUT_MS,
  REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS,
  RealtimeListenConnectionService,
  realtimeListenChannelName,
  type RealtimeListenClient,
} from './realtime-listen-connection.service.js';

class FakeClient extends EventEmitter implements RealtimeListenClient {
  readonly queries: string[] = [];
  ended = false;
  connectError: Error | null = null;
  /** 'hang': the peer went away silently; 'fail': the query errors. */
  ping: 'answer' | 'hang' | 'fail' = 'answer';
  constructor(readonly config: ClientConfig) {
    super();
  }
  connect() {
    return this.connectError ? Promise.reject(this.connectError) : Promise.resolve();
  }
  query(text: string) {
    this.queries.push(text);
    if (text === 'SELECT 1' && this.ping === 'hang') return new Promise<void>(() => undefined);
    if (text === 'SELECT 1' && this.ping === 'fail') return Promise.reject(new Error('ping'));
    return Promise.resolve();
  }
  end() {
    this.ended = true;
    return Promise.resolve();
  }
  notify(channel: string, payload: string) {
    this.emit('notification', { channel, payload, processId: 1 } satisfies Notification);
  }
}

const settings = {
  runtimeDatabaseUrl: 'postgresql://runtime:pw@localhost:5432/app?schema=public&options=-c%20x',
  runtimeSchema: 'public',
  applicationName: 'dormduri-api',
  adapterConnectionTimeoutMs: 5_000,
} as unknown as ConfigType<typeof databaseConfig>;

function setup(overrides: Partial<typeof settings> = {}) {
  const clients: FakeClient[] = [];
  const failNext: Error[] = [];
  const metrics = new RealtimeMetricsService();
  const service = new RealtimeListenConnectionService(
    { ...settings, ...overrides },
    metrics,
    (config) => {
      const client = new FakeClient(config);
      client.connectError = failNext.shift() ?? null;
      clients.push(client);
      return client;
    },
  );
  return { service, clients, failNext, metrics };
}

async function flush() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

describe('RealtimeListenConnectionService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(1);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens one runtime-role client outside the pool, named apart from it, after bootstrap', async () => {
    const { service, clients, metrics } = setup();
    expect(clients).toHaveLength(0);

    await service.onApplicationBootstrap();

    expect(clients).toHaveLength(1);
    expect(clients[0]!.config).toMatchObject({
      connectionString: 'postgresql://runtime:pw@localhost:5432/app?schema=public',
      application_name: 'dormduri-api-listen',
      options:
        '-c timezone=UTC -c search_path=public -c tcp_keepalives_idle=15 -c tcp_keepalives_interval=5 -c tcp_keepalives_count=3 -c tcp_user_timeout=30000',
      keepAlive: true,
    });
    expect(metrics.snapshot().listenConnected).toBe(true);
  });

  it('gives each channel subscriber the notifications of that channel only (a)', async () => {
    const { service, clients } = setup();
    await service.onApplicationBootstrap();
    const wake = vi.fn();
    const other = vi.fn();
    const second = vi.fn();
    await service.subscribe('notification_wake', { onNotification: wake });
    await service.subscribe('notification_wake', { onNotification: second });
    await service.subscribe('socket.io#/chat', { onNotification: other });

    clients[0]!.notify('notification_wake', 'w');
    clients[0]!.notify('unknown', 'x');

    expect(clients[0]!.queries).toEqual(['LISTEN "notification_wake"', 'LISTEN "socket.io#/chat"']);
    expect(wake).toHaveBeenCalledExactlyOnceWith('w');
    expect(second).toHaveBeenCalledExactlyOnceWith('w');
    expect(other).not.toHaveBeenCalled();
  });

  it('a throwing subscriber does not stop the other subscribers or the connection', async () => {
    const { service, clients } = setup();
    await service.onApplicationBootstrap();
    const after = vi.fn();
    await service.subscribe('c1', {
      onNotification: () => {
        throw new Error('subscriber');
      },
    });
    await service.subscribe('c1', { onNotification: after });

    clients[0]!.notify('c1', 'p');

    expect(after).toHaveBeenCalledWith('p');
    expect(service.snapshot().connected).toBe(true);
  });

  it('after an error it reads 0, reconnects, listens every channel again and calls onReconnected (b, c)', async () => {
    const { service, clients, metrics } = setup();
    const reconnected = vi.fn();
    const notified = vi.fn();
    await service.subscribe('c1', { onNotification: notified, onReconnected: reconnected });
    await service.subscribe('c2', { onNotification: vi.fn() });
    await service.onApplicationBootstrap();
    expect(clients[0]!.queries).toEqual(['LISTEN "c1"', 'LISTEN "c2"']);

    // An `error` with a listener does not throw out of emit, so the process lives.
    expect(() => clients[0]!.emit('error', new Error('terminated'))).not.toThrow();

    expect(metrics.snapshot()).toMatchObject({ listenConnected: false, listenConnectionLosses: 1 });
    expect(service.snapshot().connected).toBe(false);
    expect(clients[0]!.ended).toBe(true);
    expect(reconnected).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(clients).toHaveLength(2);
    expect(clients[1]!.queries).toEqual(['LISTEN "c1"', 'LISTEN "c2"']);
    expect(metrics.snapshot().listenConnected).toBe(true);
    expect(reconnected).toHaveBeenCalledOnce();
    // The old client's events no longer route.
    clients[0]!.notify('c1', 'old');
    clients[1]!.notify('c1', 'new');
    expect(notified).toHaveBeenCalledExactlyOnceWith('new');
  });

  it('treats a server-side end like an error and does not call onReconnected for the first connect', async () => {
    const { service, clients } = setup();
    const reconnected = vi.fn();
    await service.subscribe('c1', { onNotification: vi.fn(), onReconnected: reconnected });
    await service.onApplicationBootstrap();
    expect(reconnected).not.toHaveBeenCalled();

    clients[0]!.emit('end');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(clients).toHaveLength(2);
    expect(reconnected).toHaveBeenCalledOnce();
  });

  it('backs off doubling up to the ceiling while the database refuses, then connects', async () => {
    const { service, clients, failNext } = setup();
    failNext.push(new Error('refused'), new Error('refused'), new Error('refused'));
    await service.onApplicationBootstrap();
    expect(clients).toHaveLength(1);
    expect(service.snapshot().connected).toBe(false);

    await vi.advanceTimersByTimeAsync(999);
    expect(clients).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(clients).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(clients).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(clients).toHaveLength(4);
    expect(service.snapshot().connected).toBe(true);
    expect(REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS).toBe(30_000);
  });

  it('listens a channel subscribed while the connect is in flight', async () => {
    const { service, clients } = setup();
    const started = service.onApplicationBootstrap();
    const subscribed = service.subscribe('late', { onNotification: vi.fn() });
    await Promise.all([started, subscribed]);

    expect(clients[0]!.queries).toEqual(['LISTEN "late"']);
  });

  it('unlistens a channel when its last subscriber leaves', async () => {
    const { service, clients } = setup();
    await service.onApplicationBootstrap();
    const first = await service.subscribe('c1', { onNotification: vi.fn() });
    const second = await service.subscribe('c1', { onNotification: vi.fn() });

    await first.unsubscribe();
    expect(clients[0]!.queries).toEqual(['LISTEN "c1"']);
    await second.unsubscribe();
    expect(clients[0]!.queries).toEqual(['LISTEN "c1"', 'UNLISTEN "c1"']);
    expect(service.snapshot().channels).toEqual([]);
  });

  it('stops on module destroy without reconnecting', async () => {
    const { service, clients } = setup();
    await service.onApplicationBootstrap();

    await service.onModuleDestroy();
    clients[0]!.emit('end');
    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS * 2);

    expect(clients).toHaveLength(1);
    expect(clients[0]!.ended).toBe(true);
    expect(service.snapshot().connected).toBe(false);
  });

  it('a pending reconnect does not run after module destroy', async () => {
    const { service, clients } = setup();
    await service.onApplicationBootstrap();
    clients[0]!.emit('error', new Error('terminated'));

    await service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS * 2);
    await flush();

    expect(clients).toHaveLength(1);
  });

  it('refuses a channel name that is not a plain identifier of at most 63 bytes', async () => {
    const { service } = setup();
    await expect(service.subscribe('a"b', { onNotification: vi.fn() })).rejects.toThrow(
      'invalid channel name',
    );
    await expect(service.subscribe('x'.repeat(64), { onNotification: vi.fn() })).rejects.toThrow(
      'invalid channel name',
    );
    expect(() => service.channelName('bad name')).toThrow('invalid channel name');
  });

  it('scopes channel names to a schema other than public, because NOTIFY is database-wide', () => {
    expect(realtimeListenChannelName('socket.io', null)).toBe('socket.io');
    expect(realtimeListenChannelName('socket.io', 'public')).toBe('socket.io');
    const scoped = realtimeListenChannelName('socket.io', 'it_suite_0123');
    expect(scoped).toMatch(/^socket\.io@[0-9a-f]{12}$/u);
    expect(realtimeListenChannelName('socket.io', 'it_suite_other')).not.toBe(scoped);
    expect(setup({ runtimeSchema: 'it_suite_0123' }).service.channelName('socket.io')).toBe(scoped);
  });

  it.each([null, 'public', 'it_suite_0123'])(
    'listens on the notification channel the backoffice API signals on schema %s',
    (schema) => {
      expect(notificationOutboxChannel(schema)).toBe(
        realtimeListenChannelName(NOTIFICATION_OUTBOX_CHANNEL_BASE, schema),
      );
    },
  );

  it.each([null, 'public', 'it_suite_0123'])(
    'listens on the session end channel the backoffice API signals on schema %s',
    (schema) => {
      expect(accountSessionEndChannel(schema)).toBe(
        realtimeListenChannelName(ACCOUNT_SESSION_END_CHANNEL, schema),
      );
    },
  );

  it('a ping that answers keeps the connection; one that hangs past the timeout counts as a loss and reconnects', async () => {
    const { service, clients, metrics } = setup();
    await service.onApplicationBootstrap();
    await service.subscribe('c1', { onNotification: vi.fn() });

    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_PING_INTERVAL_MS);
    expect(clients[0]!.queries).toContain('SELECT 1');
    expect(service.snapshot().connected).toBe(true);

    clients[0]!.ping = 'hang';
    await vi.advanceTimersByTimeAsync(
      REALTIME_LISTEN_PING_INTERVAL_MS + REALTIME_LISTEN_PING_TIMEOUT_MS,
    );
    expect(clients[0]!.ended).toBe(true);
    expect(metrics.snapshot()).toMatchObject({ listenConnected: false, listenConnectionLosses: 1 });

    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS);
    expect(clients).toHaveLength(2);
    expect(clients[1]!.queries).toContain('LISTEN "c1"');
    expect(service.snapshot().connected).toBe(true);
  });

  it('a failing ping counts as a loss; destroy stops the ping', async () => {
    const { service, clients, metrics } = setup();
    await service.onApplicationBootstrap();
    clients[0]!.ping = 'fail';
    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_PING_INTERVAL_MS);
    expect(metrics.snapshot().listenConnectionLosses).toBe(1);

    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS);
    expect(clients).toHaveLength(2);
    await service.onModuleDestroy();
    const queries = clients[1]!.queries.length;
    await vi.advanceTimersByTimeAsync(REALTIME_LISTEN_PING_INTERVAL_MS * 2);
    expect(clients[1]!.queries).toHaveLength(queries);
    expect(clients).toHaveLength(2);
  });

  it('gives the session owner each session after its channels and tells it before the session closes', async () => {
    const events: string[] = [];
    const clients: FakeClient[] = [];
    const service = new RealtimeListenConnectionService(
      settings,
      new RealtimeMetricsService(),
      (config) => {
        const client = new FakeClient(config);
        clients.push(client);
        return client;
      },
    );
    service.bindSessionOwner({
      sessionOpened: (session) => {
        const index = clients.indexOf(session as FakeClient);
        events.push(`opened ${index} after ${clients[index]!.queries.join()}`);
        return Promise.resolve();
      },
      sessionLost: () => events.push(`lost ended=${clients.at(-1)!.ended}`),
    });
    await service.subscribe('c1', { onNotification: vi.fn() });

    await service.onApplicationBootstrap();
    clients[0]!.emit('error', new Error('terminated'));
    await vi.advanceTimersByTimeAsync(1_000);
    await service.onModuleDestroy();

    expect(events).toEqual([
      'opened 0 after LISTEN "c1"',
      'lost ended=false',
      'opened 1 after LISTEN "c1"',
      'lost ended=false',
    ]);
  });

  it('reconnects when the session is lost while the owner still waits for its answer', async () => {
    const clients: FakeClient[] = [];
    const service = new RealtimeListenConnectionService(
      settings,
      new RealtimeMetricsService(),
      (config) => {
        const client = new FakeClient(config);
        clients.push(client);
        return client;
      },
    );
    service.bindSessionOwner({
      sessionOpened: () => new Promise(() => undefined),
      sessionLost: vi.fn(),
    });
    void service.onApplicationBootstrap();
    await flush();
    expect(service.snapshot().connected).toBe(true);

    clients[0]!.emit('end');
    await vi.advanceTimersByTimeAsync(1_000);

    expect(clients).toHaveLength(2);
    expect(service.snapshot().connected).toBe(true);
  });
});
