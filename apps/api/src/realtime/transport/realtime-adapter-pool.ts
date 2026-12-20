import { EventEmitter } from 'node:events';
import type { QueryResult } from 'pg';
import type {
  RealtimeListenPort,
  RealtimeListenSubscription,
} from '../listen/realtime-listen.port.js';
import type { RealtimeAdapterMessageSeal } from './realtime-adapter-message-seal.js';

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

/** The adapter's statements a facade query takes; anything else is refused, so no other path sends plaintext. */
export class RealtimeAdapterPoolStatementError extends Error {
  constructor() {
    super('[RealtimeAdapterPool] statement not taken by the adapter facade');
    this.name = 'RealtimeAdapterPoolStatementError';
  }
}

/** An attachment row that does not open with the adapter message key. */
export class RealtimeAdapterMessageRejectedError extends Error {
  constructor() {
    super('[RealtimeAdapterPool] attachment rejected');
    this.name = 'RealtimeAdapterMessageRejectedError';
  }
}

export type RealtimeAdapterMessageRejection = 'notification' | 'attachment';

const LISTEN_STATEMENT = /^LISTEN "([^"]+)"$/u;
const NOTIFY_STATEMENT = 'SELECT pg_notify($1, $2)';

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
    private readonly seal: RealtimeAdapterMessageSeal,
    private readonly onRejected: (kind: RealtimeAdapterMessageRejection) => void,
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
    // Any role can NOTIFY on the channel; only a payload sealed for this channel reaches the adapter.
    const opened = this.seal.openText(channel, payload);
    if (opened === null) {
      this.onRejected('notification');
      return;
    }
    this.emit('notification', { channel, payload: opened, processId: 0 });
  }
}

/**
 * The facade pool the Socket.IO Postgres adapter receives: `connect()` gives a view of the platform LISTEN
 * connection, `query()` runs the adapter's statements on the runtime pool. It seals what the adapter puts in the
 * database (the NOTIFY payload with its channel, the attachment row with the table) and opens what it reads back;
 * it refuses any other statement. After `close()` it refuses new queries and waits for those in flight, so the
 * adapter's last NOTIFY lands before the runtime pool ends.
 */
export function createRealtimeAdapterPool(options: {
  listen: RealtimeListenPort;
  /** The adapter channel prefix with its `#` separator. */
  channelPrefix: string;
  /** The attachment table as the adapter writes it into its SQL. */
  attachmentTable: string;
  seal: RealtimeAdapterMessageSeal;
  onRejected(kind: RealtimeAdapterMessageRejection): void;
  query(text: string, values?: unknown[]): Promise<QueryResult>;
}): RealtimeAdapterPool & { close(): Promise<void> } {
  const { attachmentTable, channelPrefix, seal } = options;
  const insertStatement = `INSERT INTO ${attachmentTable} (payload) VALUES ($1) RETURNING id;`;
  const selectStatement = `SELECT payload FROM ${attachmentTable} WHERE id = $1`;
  const cleanupPrefix = `DELETE FROM ${attachmentTable} WHERE created_at < now() - interval '`;
  const inFlight = new Set<Promise<unknown>>();
  let closed = false;

  async function run(text: string, values: unknown[] | undefined): Promise<QueryResult> {
    if (text === NOTIFY_STATEMENT) {
      const [channel, payload] = values ?? [];
      if (
        typeof channel !== 'string' ||
        !channel.startsWith(channelPrefix) ||
        typeof payload !== 'string'
      ) {
        throw new RealtimeAdapterPoolStatementError();
      }
      return options.query(text, [channel, seal.sealText(channel, payload)]);
    }
    if (text === insertStatement) {
      const [payload] = values ?? [];
      if (!(payload instanceof Uint8Array)) throw new RealtimeAdapterPoolStatementError();
      return options.query(text, [seal.sealBytes(attachmentTable, payload)]);
    }
    if (text === selectStatement) {
      const result = await options.query(text, values);
      const rows = (result.rows as { payload?: unknown }[]).map((row) => {
        const opened =
          row.payload instanceof Uint8Array ? seal.openBytes(attachmentTable, row.payload) : null;
        if (opened === null) {
          options.onRejected('attachment');
          throw new RealtimeAdapterMessageRejectedError();
        }
        return { ...row, payload: opened };
      });
      return { ...result, rows };
    }
    if (
      text.startsWith(cleanupPrefix) &&
      /^\d+ milliseconds'$/u.test(text.slice(cleanupPrefix.length))
    ) {
      return options.query(text, values);
    }
    throw new RealtimeAdapterPoolStatementError();
  }

  return {
    connect() {
      if (closed) return Promise.reject(new RealtimeAdapterPoolClosedError());
      return Promise.resolve(
        new RealtimeAdapterListenClient(options.listen, channelPrefix, seal, (kind) =>
          options.onRejected(kind),
        ),
      );
    },
    query(text, values) {
      if (closed) return Promise.reject(new RealtimeAdapterPoolClosedError());
      const pending = run(text, values);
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
