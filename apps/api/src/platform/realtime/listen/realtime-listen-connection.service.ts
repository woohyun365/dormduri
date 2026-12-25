import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { Client, type ClientConfig, type Notification } from 'pg';
import databaseConfig from '../../platform/database/database.config.js';
import {
  buildPrismaSessionOptions,
  stripPrismaConnectionOptions,
} from '../../platform/database/prisma.service.js';
import { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import {
  assertRealtimeListenChannel,
  realtimeListenChannelName,
} from './realtime-listen-channel-names.js';
import {
  type RealtimeListenHandlers,
  type RealtimeListenPort,
  type RealtimeListenSessionOwner,
  type RealtimeListenSessionPort,
  type RealtimeListenSubscription,
} from './realtime-listen.port.js';

export { realtimeListenChannelName } from './realtime-listen-channel-names.js';

type DatabaseSettings = ConfigType<typeof databaseConfig>;

/** The part of `pg.Client` the LISTEN connection uses; a unit test passes a fake. */
export interface RealtimeListenClient {
  connect(): Promise<unknown>;
  query(text: string, values?: unknown[]): Promise<unknown>;
  end(): Promise<unknown>;
  on(event: 'notification', listener: (message: Notification) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  on(event: 'end', listener: () => void): unknown;
  removeAllListeners(event?: string): unknown;
}

export const REALTIME_LISTEN_CLIENT_FACTORY = Symbol('REALTIME_LISTEN_CLIENT_FACTORY');
export type RealtimeListenClientFactory = (config: ClientConfig) => RealtimeListenClient;

/** The application name suffix of the LISTEN connection, so `pg_stat_activity` tells it from the runtime pool. */
export const REALTIME_LISTEN_APPLICATION_NAME_SUFFIX = '-listen';
export const REALTIME_LISTEN_RECONNECT_BASE_DELAY_MS = 1_000;
export const REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS = 30_000;
/**
 * A LISTEN connection only reads, so a peer that went away without a FIN or RST (a failover, a dropped NAT entry)
 * leaves it open and silent. A ping on this interval that does not answer within the timeout counts as a loss.
 */
export const REALTIME_LISTEN_PING_INTERVAL_MS = 30_000;
export const REALTIME_LISTEN_PING_TIMEOUT_MS = 10_000;
/**
 * The server side of the same silent loss: PostgreSQL keeps the session, and the background job lock it carries, until
 * it notices. These make it end the session after about 30 seconds instead of the system default of hours.
 */
export const REALTIME_LISTEN_SERVER_KEEPALIVE_OPTIONS = [
  '-c tcp_keepalives_idle=15',
  '-c tcp_keepalives_interval=5',
  '-c tcp_keepalives_count=3',
  '-c tcp_user_timeout=30000',
].join(' ');

export class RealtimeListenPingTimeoutError extends Error {
  constructor() {
    super('[RealtimeListen] ping timed out');
    this.name = 'RealtimeListenPingTimeoutError';
  }
}

interface Subscriber {
  readonly handlers: RealtimeListenHandlers;
}

function errorType(error: unknown) {
  return error instanceof Error ? error.name : typeof error;
}

/**
 * The platform LISTEN connection of this instance: one `pg.Client` on the runtime
 * role, outside the runtime pool. It routes each notification to the subscribers of its channel, and after an
 * `error` or `end` it reconnects with backoff, listens every channel again and calls `onReconnected`; the
 * connected gauge is 0 while it is down. A periodic ping finds a connection whose peer went away silently. It starts after the Prisma clients connect and stops before they disconnect.
 * The session owner gets each new session last, so a slow answer never delays the channels.
 */
@Injectable()
export class RealtimeListenConnectionService
  implements RealtimeListenPort, RealtimeListenSessionPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger('RealtimeListen');
  private readonly subscribers = new Map<string, Set<Subscriber>>();
  private readonly createClient: RealtimeListenClientFactory;
  private client: RealtimeListenClient | null = null;
  private sessionOwner: RealtimeListenSessionOwner | null = null;
  private connecting = false;
  private connectedOnce = false;
  private stopped = false;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(databaseConfig.KEY)
    private readonly settings: DatabaseSettings,
    private readonly metrics: RealtimeMetricsService,
    @Optional()
    @Inject(REALTIME_LISTEN_CLIENT_FACTORY)
    createClient?: RealtimeListenClientFactory,
  ) {
    this.createClient = createClient ?? ((config) => new Client(config));
  }

  bindSessionOwner(owner: RealtimeListenSessionOwner): void {
    this.sessionOwner = owner;
  }

  channelName(base: string): string {
    const channel = realtimeListenChannelName(base, this.settings.runtimeSchema);
    assertRealtimeListenChannel(channel);
    return channel;
  }

  async subscribe(
    channel: string,
    handlers: RealtimeListenHandlers,
  ): Promise<RealtimeListenSubscription> {
    assertRealtimeListenChannel(channel);
    const subscriber: Subscriber = { handlers };
    let channelSubscribers = this.subscribers.get(channel);
    const isNewChannel = !channelSubscribers;
    if (!channelSubscribers) {
      channelSubscribers = new Set();
      this.subscribers.set(channel, channelSubscribers);
    }
    channelSubscribers.add(subscriber);
    // While down or connecting, the connect loop listens every subscribed channel.
    if (isNewChannel && this.client) await this.runOnClient(this.client, 'LISTEN', channel);
    return { unsubscribe: () => this.unsubscribe(channel, subscriber) };
  }

  async onApplicationBootstrap() {
    this.stopped = false;
    await this.connect();
  }

  async onModuleDestroy() {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.stopPing();
    const client = this.client;
    this.client = null;
    if (!client) return;
    this.sessionOwner?.sessionLost();
    this.metrics.recordListenConnectionState(false);
    client.removeAllListeners('end');
    client.removeAllListeners('notification');
    await client.end().catch(() => undefined);
  }

  /** Connection state for metrics and diagnostics; the channel names carry no user data. */
  snapshot() {
    return { connected: this.client !== null, channels: [...this.subscribers.keys()].sort() };
  }

  private async unsubscribe(channel: string, subscriber: Subscriber) {
    const channelSubscribers = this.subscribers.get(channel);
    if (!channelSubscribers?.delete(subscriber) || channelSubscribers.size > 0) return;
    this.subscribers.delete(channel);
    if (this.client) await this.runOnClient(this.client, 'UNLISTEN', channel);
  }

  private async runOnClient(
    client: RealtimeListenClient,
    command: 'LISTEN' | 'UNLISTEN',
    channel: string,
  ) {
    try {
      await client.query(`${command} "${channel}"`);
    } catch (error) {
      // A lost connection also emits `error` or `end`; the reconnect listens the current channels again.
      this.logger.warn(`[RealtimeListen] ${command} failed errorType=${errorType(error)}`);
    }
  }

  private async connect() {
    if (this.stopped || this.connecting || this.client) return;
    this.connecting = true;
    const client = this.createClient({
      connectionString: stripPrismaConnectionOptions(this.settings.runtimeDatabaseUrl),
      connectionTimeoutMillis: this.settings.adapterConnectionTimeoutMs,
      application_name: `${this.settings.applicationName}${REALTIME_LISTEN_APPLICATION_NAME_SUFFIX}`,
      options: `${buildPrismaSessionOptions(this.settings.runtimeSchema)} ${REALTIME_LISTEN_SERVER_KEEPALIVE_OPTIONS}`,
      keepAlive: true,
    });
    // An `error` with no listener would end the process; every error becomes a reconnect.
    client.on('error', (error) => this.handleConnectionLost(client, error));
    client.on('end', () => this.handleConnectionLost(client, null));
    client.on('notification', (message) => this.route(message));
    try {
      await client.connect();
      const listened = new Set<string>();
      for (;;) {
        const pending = [...this.subscribers.keys()].filter((channel) => !listened.has(channel));
        if (pending.length === 0) break;
        for (const channel of pending) {
          await client.query(`LISTEN "${channel}"`);
          listened.add(channel);
        }
      }
      if (this.stopped) {
        client.removeAllListeners('end');
        await client.end().catch(() => undefined);
        return;
      }
      // No await between the last pending check and this: a later subscribe sees the client and listens itself.
      this.client = client;
      this.attempt = 0;
      this.startPing(client);
      this.metrics.recordListenConnectionState(true);
      const reconnected = this.connectedOnce;
      this.connectedOnce = true;
      if (reconnected) this.notifyReconnected();
    } catch (error) {
      this.logger.warn(`[RealtimeListen] connect failed errorType=${errorType(error)}`);
      client.removeAllListeners('end');
      client.removeAllListeners('notification');
      void client.end().catch(() => undefined);
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
    // After `connecting` is off: a session lost while the owner uses it reconnects as usual.
    if (this.client === client) await this.sessionOwner?.sessionOpened(client);
  }

  private handleConnectionLost(client: RealtimeListenClient, error: Error | null) {
    // A failure while connecting belongs to `connect`, which schedules the next attempt itself.
    if (client !== this.client) return;
    this.client = null;
    this.stopPing();
    this.sessionOwner?.sessionLost();
    this.metrics.recordListenConnectionState(false);
    this.metrics.recordListenConnectionLost();
    this.logger.warn(
      `[RealtimeListen] connection lost errorType=${error ? errorType(error) : 'end'}`,
    );
    client.removeAllListeners('end');
    client.removeAllListeners('notification');
    void client.end().catch(() => undefined);
    this.scheduleReconnect();
  }

  private startPing(client: RealtimeListenClient) {
    this.stopPing();
    this.pingTimer = setInterval(() => void this.ping(client), REALTIME_LISTEN_PING_INTERVAL_MS);
    this.pingTimer.unref();
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  private async ping(client: RealtimeListenClient) {
    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        client.query('SELECT 1'),
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new RealtimeListenPingTimeoutError()),
            REALTIME_LISTEN_PING_TIMEOUT_MS,
          );
          timeout.unref();
        }),
      ]);
    } catch (error) {
      this.handleConnectionLost(client, error instanceof Error ? error : new Error(String(error)));
    } finally {
      clearTimeout(timeout);
    }
  }

  private scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const ceiling = Math.min(
      REALTIME_LISTEN_RECONNECT_MAX_DELAY_MS,
      REALTIME_LISTEN_RECONNECT_BASE_DELAY_MS * 2 ** this.attempt,
    );
    this.attempt += 1;
    // Half to all of the ceiling, so instances that lost the database together do not return together.
    const delay = Math.floor(ceiling * (0.5 + Math.random() / 2));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
    this.reconnectTimer.unref();
  }

  private route(message: Notification) {
    for (const subscriber of this.subscribers.get(message.channel) ?? []) {
      try {
        subscriber.handlers.onNotification(message.payload ?? '');
      } catch (error) {
        this.logger.warn(`[RealtimeListen] subscriber failed errorType=${errorType(error)}`);
      }
    }
  }

  private notifyReconnected() {
    for (const channelSubscribers of this.subscribers.values()) {
      for (const subscriber of channelSubscribers) {
        try {
          subscriber.handlers.onReconnected?.();
        } catch (error) {
          this.logger.warn(
            `[RealtimeListen] reconnect callback failed errorType=${errorType(error)}`,
          );
        }
      }
    }
  }
}
