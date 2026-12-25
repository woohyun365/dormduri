import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createAdapter } from '@socket.io/postgres-adapter';
import type { Namespace } from 'socket.io';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { REALTIME_LISTEN_PORT, type RealtimeListenPort } from '../listen/realtime-listen.port.js';
import { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import realtimePlatformConfig, {
  type RealtimePlatformSettings,
} from '../realtime-platform.config.js';
import { RealtimeAdapterMessageSeal } from './realtime-adapter-message-seal.js';
import {
  createRealtimeAdapterPool,
  RealtimeAdapterPoolClosedError,
  type RealtimeAdapterMessageRejection,
} from './realtime-adapter-pool.js';

/**
 * The adapter's attachment table, the Prisma model `SocketIoAttachment`. The adapter puts the name into its
 * SQL as written, so it carries the identifier quotes; its columns `id`·`created_at`·`payload` are the adapter's.
 */
export const REALTIME_ADAPTER_ATTACHMENT_TABLE = '"SocketIoAttachment"';
/** The adapter channel base; a namespace channel is `<channelName(base)>#<namespace>`. */
export const REALTIME_ADAPTER_CHANNEL_BASE = 'socket.io';
/**
 * A message whose JSON is longer than this goes through the attachment table. Sealing turns n bytes into
 * `3 + 4·⌈(n + 28) / 3⌉` bytes of text (6707 for 5000), and PostgreSQL takes a NOTIFY payload shorter than 8000 bytes.
 */
export const REALTIME_ADAPTER_PAYLOAD_THRESHOLD_BYTES = 5_000;

type ClusterAdapter = ReturnType<ReturnType<typeof createAdapter>>;
export type RealtimeAdapterConstructor = (namespace: Namespace) => ClusterAdapter;

/**
 * The Socket.IO Postgres adapter of this instance: a broadcast to a room reaches the sockets of that room on every
 * instance. A broadcast whose JSON is longer than 5000 bytes, or with binary, goes through the attachment table; the
 * adapter deletes rows older than 30 seconds every 30 seconds. What it puts in the database is sealed with the adapter
 * message key, and a message that does not open is dropped and counted. Heartbeat and request timeouts are the 0.5.0
 * defaults (5 s heartbeat, 10 s node timeout, 5 s request timeout). On module destroy, before the Prisma clients
 * disconnect, it closes every namespace adapter and waits for their last queries.
 */
@Injectable()
export class RealtimeClusterAdapterService implements OnModuleDestroy {
  private readonly logger = new Logger('RealtimeClusterAdapter');
  private readonly adapters = new Set<ClusterAdapter>();
  private readonly pool: ReturnType<typeof createRealtimeAdapterPool>;
  private constructorOnce: RealtimeAdapterConstructor | null = null;
  private closed = false;
  readonly channelPrefix: string;

  constructor(
    @Inject(REALTIME_LISTEN_PORT) listen: RealtimeListenPort,
    prisma: PrismaService,
    @Inject(realtimePlatformConfig.KEY) settings: RealtimePlatformSettings,
    private readonly metrics: RealtimeMetricsService,
  ) {
    this.channelPrefix = listen.channelName(REALTIME_ADAPTER_CHANNEL_BASE);
    this.pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: `${this.channelPrefix}#`,
      attachmentTable: REALTIME_ADAPTER_ATTACHMENT_TABLE,
      seal: new RealtimeAdapterMessageSeal(settings.adapterMessageKeyBase64),
      onRejected: (kind) => this.handleRejected(kind),
      query: (text, values) => prisma.queryPool(text, values),
    });
  }

  /** The adapter constructor the root server takes; one PubSub client serves every namespace. */
  adapterConstructor(): RealtimeAdapterConstructor {
    if (this.constructorOnce) return this.constructorOnce;
    // 0.5.0 types the pool as `pg.Pool` but calls only `connect()` (once, for its LISTEN client) and `query()`.
    const create = createAdapter(this.pool as unknown as Parameters<typeof createAdapter>[0], {
      channelPrefix: this.channelPrefix,
      tableName: REALTIME_ADAPTER_ATTACHMENT_TABLE,
      payloadThreshold: REALTIME_ADAPTER_PAYLOAD_THRESHOLD_BYTES,
      errorHandler: (error) => this.handleAdapterError(error),
    });
    const adapters = this.adapters;
    // Socket.IO calls the adapter constructor with `new`; a function that returns an object gives that object.
    this.constructorOnce = function realtimeClusterAdapter(namespace: Namespace) {
      const adapter = create(namespace);
      const close = adapter.close.bind(adapter);
      let adapterClosed = false;
      // Module destroy closes it first; the server close after that must not publish again.
      adapter.close = () => {
        if (adapterClosed) return;
        adapterClosed = true;
        adapters.delete(adapter);
        close();
      };
      adapters.add(adapter);
      return adapter;
    };
    return this.constructorOnce;
  }

  async onModuleDestroy() {
    this.closed = true;
    for (const adapter of [...this.adapters]) adapter.close();
    await this.pool.close();
  }

  private handleRejected(kind: RealtimeAdapterMessageRejection) {
    this.metrics.recordAdapterMessageRejected(kind);
    this.logger.warn(`[RealtimeClusterAdapter] adapter message rejected source=${kind}`);
  }

  private handleAdapterError(error: Error) {
    if (this.closed && error instanceof RealtimeAdapterPoolClosedError) return;
    this.logger.warn(`[RealtimeClusterAdapter] adapter error errorType=${error.name}`);
  }
}
