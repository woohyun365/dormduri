import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';
import type { RealtimeMetricsService } from '../observability/realtime.metrics.js';
import type { RealtimePlatformSettings } from '../realtime-platform.config.js';
import { createRealtimeAllowRequestIpRateLimiter } from './realtime-allow-request-limiter.js';
import { createRealtimeAllowRequest } from './realtime-origin-policy.js';
import type { RealtimeAdapterConstructor } from './realtime-cluster-adapter.service.js';

export type RealtimeHandshakeMetrics = Pick<RealtimeMetricsService, 'recordHandshakeRejection'>;
export interface RealtimeClusterAdapterSource {
  adapterConstructor(): RealtimeAdapterConstructor;
}

/**
 * The one realtime root server shares the DI snapshot, not gateway import-time env. It serves
 * websocket only: a polling request gets Engine.IO's 400 `Transport unknown`, and a refused Origin
 * or pre-auth IP budget gets the 400 of a refused upgrade with no CORS headers to read. With a cluster adapter
 * source, a room broadcast reaches that room's sockets on every API instance (realtime platform plan D-RT5).
 */
export class RealtimeIoAdapter extends IoAdapter {
  private readonly boundaryOptions: Partial<ServerOptions>;

  constructor(
    app: INestApplicationContext,
    settings: RealtimePlatformSettings,
    metrics?: RealtimeHandshakeMetrics,
    private readonly clusterAdapter?: RealtimeClusterAdapterSource,
  ) {
    super(app);
    const preAuthIpLimit = createRealtimeAllowRequestIpRateLimiter(settings);
    this.boundaryOptions = {
      transports: ['websocket'],
      allowRequest: createRealtimeAllowRequest(settings.allowedOrigins, {
        proxyProfile: settings.proxyProfile,
        onOriginRejected: () => metrics?.recordHandshakeRejection('origin'),
        preAuthRateLimit: (request) => {
          const allowed = preAuthIpLimit(request);
          if (!allowed) metrics?.recordHandshakeRejection('rate_limit');
          return allowed;
        },
      }),
    };
  }

  override createIOServer(port: number, options?: Partial<ServerOptions>): Server {
    // Nest creates the root before its namespace; do not predicate this on namespace.
    // Nest may pass no options; Socket.IO's Server takes partial options although IoAdapter types them in full.
    const server = super.createIOServer(port, {
      ...options,
      ...this.boundaryOptions,
    } as ServerOptions);
    if (this.clusterAdapter) server.adapter(this.clusterAdapter.adapterConstructor());
    return server;
  }
}
