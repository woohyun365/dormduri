import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createAdapter } from '@socket.io/postgres-adapter';
import type { Namespace } from 'socket.io';
import { PrismaService } from '../../platform/database/prisma.service.js';
import { REALTIME_LISTEN_PORT, type RealtimeListenPort } from '../listen/realtime-listen.port.js';
import {
  createRealtimeAdapterPool,
  RealtimeAdapterPoolClosedError,
} from './realtime-adapter-pool.js';

/**
 * The adapter's attachment table, the Prisma model `SocketIoAttachment` (RT2-Q1). The adapter puts the name into its
 * SQL as written, so it carries the identifier quotes; its columns `id`·`created_at`·`payload` are the adapter's.
 */
export const REALTIME_ADAPTER_ATTACHMENT_TABLE = '"SocketIoAttachment"';
/** The adapter channel base; a namespace channel is `<channelName(base)>#<namespace>`. */
export const REALTIME_ADAPTER_CHANNEL_BASE = 'socket.io';

type ClusterAdapter = ReturnType<ReturnType<typeof createAdapter>>;
export type RealtimeAdapterConstructor = (namespace: Namespace) => ClusterAdapter;

/**
 * The Socket.IO Postgres adapter of this instance (realtime platform plan D-RT5): a broadcast to a room reaches the
 * sockets of that room on every instance. A broadcast of 8000 bytes or more, or with binary, goes through the
 * attachment table, which the adapter cleans every 30 seconds. Heartbeat and request timeouts are the 0.5.0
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

  constructor(@Inject(REALTIME_LISTEN_PORT) listen: RealtimeListenPort, prisma: PrismaService) {
    this.channelPrefix = listen.channelName(REALTIME_ADAPTER_CHANNEL_BASE);
    this.pool = createRealtimeAdapterPool({
      listen,
      channelPrefix: `${this.channelPrefix}#`,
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

  private handleAdapterError(error: Error) {
    if (this.closed && error instanceof RealtimeAdapterPoolClosedError) return;
    this.logger.warn(`[RealtimeClusterAdapter] adapter error errorType=${error.name}`);
  }
}
