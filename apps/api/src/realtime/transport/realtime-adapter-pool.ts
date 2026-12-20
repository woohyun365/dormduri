import { EventEmitter } from 'node:events';
import type { QueryResult } from 'pg';
import type {
  RealtimeListenPort,
  RealtimeListenSubscription,
} from '../listen/realtime-listen.port.js';

/** What `@socket.io/postgres-adapter` 0.5.0 calls on the pool it is given. */
export interface RealtimeAdapterPool {
  connect(): Promise<RealtimeAdapterListenClient>;
  query(text: string, values?: unknown[]): Promise<QueryResult>;
}

export class RealtimeAdapterPoolClosedError extends Error {
  constructor() {
    super('[RealtimeAdapterPool] closed');
    this.name = 'RealtimeAdapterPoolClosedError';
  }
}

const LISTEN_STATEMENT = /^LISTEN "([^"]+)"$/u;

/**
 * The client the adapter holds for its LISTEN: a view of the platform LISTEN connection, not a pool connection. It
 * takes only `LISTEN` on adapter channels and forwards only their notifications. It never emits `end`: the
 * platform reconnects and listens the channels again, so the adapter keeps this client. `release()` stops the
 * forwarding and leaves the platform connection open.
 */
export class RealtimeAdapterListenClient extends EventEmitter {
  private readonly subscriptions = new Map<string, Promise<RealtimeListenSubscription>>();
  private released = false;

  constructor(
    private readonly listen: RealtimeListenPort,
    private readonly channelPrefix: string,
  ) {
    super();
  }

  async query(text: string): Promise<{ rows: never[] }> {
    const channel = LISTEN_STATEMENT.exec(text)?.[1];
    if (!channel || !channel.startsWith(this.channelPrefix)) {
      throw new Error(
        '[RealtimeAdapterPool] the adapter client takes only LISTEN on adapter channels',
      );
    }
    if (!this.released && !this.subscriptions.has(channel)) {
      const subscription = this.listen.subscribe(channel, {
        onNotification: (payload) => this.forward(channel, payload),
      });
      this.subscriptions.set(channel, subscription);
      await subscription;
    }
    return { rows: [] };
  }

  release() {
    this.released = true;
    for (const subscription of this.subscriptions.values()) {
      void subscription.then((active) => active.unsubscribe()).catch(() => undefined);
    }
    this.subscriptions.clear();
    this.removeAllListeners();
  }

  private forward(channel: string, payload: string) {
    // The platform routes by channel already; this second check keeps any other channel's payload, which the
    // adapter would parse as its own message, away from it.
    if (this.released || !channel.startsWith(this.channelPrefix)) return;
    this.emit('notification', { channel, payload, processId: 0 });
  }
}

/**
 * The facade pool the Socket.IO Postgres adapter receives (realtime platform plan D-RT4): `connect()` gives a view
 * of the platform LISTEN connection, `query()` runs on the runtime pool. After `close()` it refuses new queries
 * and waits for those in flight, so the adapter's last NOTIFY lands before the runtime pool ends.
 */
export function createRealtimeAdapterPool(options: {
  listen: RealtimeListenPort;
  /** The adapter channel prefix with its `#` separator. */
  channelPrefix: string;
  query(text: string, values?: unknown[]): Promise<QueryResult>;
}): RealtimeAdapterPool & { close(): Promise<void> } {
  const inFlight = new Set<Promise<unknown>>();
  let closed = false;
  return {
    connect() {
      if (closed) return Promise.reject(new RealtimeAdapterPoolClosedError());
      return Promise.resolve(
        new RealtimeAdapterListenClient(options.listen, options.channelPrefix),
      );
    },
    query(text, values) {
      if (closed) return Promise.reject(new RealtimeAdapterPoolClosedError());
      const pending = options.query(text, values);
      inFlight.add(pending);
      void pending.then(
        () => inFlight.delete(pending),
        () => inFlight.delete(pending),
      );
      return pending;
    },
    async close() {
      closed = true;
      await Promise.allSettled([...inFlight]);
    },
  };
}
