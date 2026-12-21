import { Module } from '@nestjs/common';
import { DomainMetricDefinitionsModule } from '../platform/observability/metrics/domain-metric-definitions.module.js';
import { RealtimeConnectionLimiterService } from './connection/realtime-connection-limiter.service.js';
import { RealtimeConnectionRegistry } from './lifetime/realtime-connection-registry.service.js';
import { RealtimeListenChannelNames } from './listen/realtime-listen-channel-names.js';
import { REALTIME_METRIC_DEFINITIONS } from './observability/realtime-metric.definitions.js';
import { RealtimeMetricsService } from './observability/realtime.metrics.js';
import { REALTIME_DISPATCH_METRICS_PORT } from './realtime.tokens.js';

/**
 * Neutral realtime platform: connection limits, the registry of open connections, channel names and metrics shared by
 * every namespace.
 * AppModule imports it for the IoAdapter; a domain module that registers a namespace imports it
 * for the connection base and the dispatch metrics port.
 */
@Module({
  imports: [DomainMetricDefinitionsModule.register('realtime', REALTIME_METRIC_DEFINITIONS)],
  providers: [
    RealtimeMetricsService,
    RealtimeConnectionLimiterService,
    RealtimeConnectionRegistry,
    RealtimeListenChannelNames,
    { provide: REALTIME_DISPATCH_METRICS_PORT, useExisting: RealtimeMetricsService },
  ],
  exports: [
    RealtimeMetricsService,
    RealtimeConnectionLimiterService,
    RealtimeConnectionRegistry,
    RealtimeListenChannelNames,
    REALTIME_DISPATCH_METRICS_PORT,
  ],
})
export class RealtimeModule {}
