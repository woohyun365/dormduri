import { Inject, Injectable, Optional, type OnApplicationBootstrap } from '@nestjs/common';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../../platform/observability/metrics/domain-metrics.port.js';
import type { RealtimeConnectionRateLimitScope } from '../connection/realtime-connection-limiter.service.js';
import {
  realtimeConnectionFailureReasonSchema,
  type RealtimeConnectionFailureReason,
  type RealtimeDisconnectReason,
} from '@repo/shared/realtime';
import type { RealtimeAdapterMessageRejection } from '../transport/realtime-adapter-pool.js';
import { REALTIME_HANDSHAKE_NAMESPACE_LABEL } from '../realtime.constants.js';
import type {
  RealtimeDispatchMetricsPort,
  RealtimeDispatcherName,
  RealtimeDispatcherSkippedReason,
} from '../realtime.tokens.js';

export type RealtimeHandshakeRejectionReason = 'origin' | 'rate_limit';
/**
 * `synthetic_account`: a valid ticket of a synthetic account in a namespace that does not admit one.
 * `ticket_unavailable`: the ticket consumer failed (its database is unavailable), so the socket is refused.
 */
export type RealtimeAuthFailureReason =
  'ticket_invalid' | 'synthetic_account' | 'ticket_unavailable';

/** `partial`: the reconsent gate of some sessions could not be read again; the next recheck retries them. */
export type RealtimeConnectionJudgmentOutcome = 'success' | 'partial' | 'failure';

type DispatcherMetrics = {
  totalClaimed: number;
  totalPublished: number;
  totalFailed: number;
  totalSkippedPublisherUnbound: number;
  lastClaimedCount: number;
  lastPublishedCount: number;
  lastFailedCount: number;
  lastSkippedReason: RealtimeDispatcherSkippedReason | null;
  lastRunAt: string | null;
  lastFailureAt: string | null;
  oldestClaimedOutboxLagSeconds: number;
};

function createDispatcherMetrics(): DispatcherMetrics {
  return {
    totalClaimed: 0,
    totalPublished: 0,
    totalFailed: 0,
    totalSkippedPublisherUnbound: 0,
    lastClaimedCount: 0,
    lastPublishedCount: 0,
    lastFailedCount: 0,
    lastSkippedReason: null,
    lastRunAt: null,
    lastFailureAt: null,
    oldestClaimedOutboxLagSeconds: 0,
  };
}

const HANDSHAKE_SCOPES: Record<RealtimeHandshakeRejectionReason, string> = {
  origin: 'handshake',
  rate_limit: 'realtime:handshake:ip',
};

/** Instance-local realtime platform metrics: handshake, connection and dispatcher families. */
@Injectable()
export class RealtimeMetricsService implements RealtimeDispatchMetricsPort, OnApplicationBootstrap {
  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  private connectedSockets = 0;
  private totalConnections = 0;
  private publishFailures = 0;
  private oldestClaimedOutboxLagSeconds = 0;
  private readonly dispatcherMetrics: Record<RealtimeDispatcherName, DispatcherMetrics> = {
    chat: createDispatcherMetrics(),
    notification: createDispatcherMetrics(),
  };
  private originRejections = 0;
  private listenConnected = false;
  private listenConnectionLosses = 0;
  private readonly adapterMessageRejections = new Map<RealtimeAdapterMessageRejection, number>();
  private readonly rateLimitRejections = new Map<string, number>();
  private readonly authFailures = new Map<RealtimeAuthFailureReason, number>();

  // Labelled counters show no sample until a label set is used, so a new process adds every reason at 0: the alert and
  // the dashboard read 0, not "no data", while no browser has reported a failure.
  onApplicationBootstrap(): void {
    for (const reason of realtimeConnectionFailureReasonSchema.options) {
      this.countClientConnectionFailure(reason, 0);
    }
  }

  recordSocketConnected() {
    this.connectedSockets += 1;
    this.totalConnections += 1;
    recordDomainMetricSafely(this.domainMetrics, (metrics) => {
      metrics.setGauge({ name: 'api_realtime_connected_sockets', value: this.connectedSockets });
      metrics.incrementCounter({ name: 'api_realtime_connections_total' });
    });
  }

  recordSocketDisconnected() {
    this.connectedSockets = Math.max(0, this.connectedSockets - 1);
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({ name: 'api_realtime_connected_sockets', value: this.connectedSockets }),
    );
  }

  recordHandshakeRejection(reason: RealtimeHandshakeRejectionReason) {
    if (reason === 'origin') {
      this.originRejections += 1;
    } else {
      this.countRateLimit(HANDSHAKE_SCOPES[reason]);
    }
    this.recordRejection({
      namespace: REALTIME_HANDSHAKE_NAMESPACE_LABEL,
      reason,
      scope: HANDSHAKE_SCOPES[reason],
    });
  }

  /** The ticket route is HTTP, before any namespace; its refusals carry the handshake namespace label. */
  recordTicketRateLimitRejection(scope: RealtimeConnectionRateLimitScope) {
    this.countRateLimit(scope);
    this.recordRejection({
      namespace: REALTIME_HANDSHAKE_NAMESPACE_LABEL,
      reason: 'rate_limit',
      scope,
    });
  }

  recordConnectionRateLimitRejection(namespace: string, scope: RealtimeConnectionRateLimitScope) {
    this.countRateLimit(scope);
    this.recordRejection({ namespace, reason: 'rate_limit', scope });
  }

  recordConnectionAuthFailure(namespace: string, reason: RealtimeAuthFailureReason) {
    this.authFailures.set(reason, (this.authFailures.get(reason) ?? 0) + 1);
    this.recordRejection({ namespace, reason, scope: 'auth' });
  }

  /** A browser reported that it could not hold a connection; the report carries the reason and no user identifier. */
  recordClientConnectionFailure(reason: RealtimeConnectionFailureReason) {
    this.countClientConnectionFailure(reason);
  }

  /** The server closed an open connection because its session ended, its account is restricted or it owes reconsent. */
  recordConnectionClosed(reason: RealtimeDisconnectReason) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_realtime_connection_closes_total',
        labels: { reason },
      }),
    );
  }

  /** A judgment a signal, a new connection or an expiry started, of the connections it concerns. */
  recordConnectionJudgment(outcome: RealtimeConnectionJudgmentOutcome, seconds: number) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.observeHistogram({
        name: 'api_realtime_connection_judgment_duration_seconds',
        labels: { outcome },
        value: seconds,
      }),
    );
  }

  /** One recheck of every open connection of this instance. */
  recordConnectionRecheck(outcome: RealtimeConnectionJudgmentOutcome, seconds: number) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.observeHistogram({
        name: 'api_realtime_connection_recheck_duration_seconds',
        labels: { outcome },
        value: seconds,
      }),
    );
  }

  /** The platform LISTEN connection is up (1) or down (0); it reads 0 until the first connect. */
  recordListenConnectionState(connected: boolean) {
    this.listenConnected = connected;
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.setGauge({ name: 'api_realtime_listen_connected', value: connected ? 1 : 0 }),
    );
  }

  recordListenConnectionLost() {
    this.listenConnectionLosses += 1;
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({ name: 'api_realtime_listen_connection_losses_total' }),
    );
  }

  /** A NOTIFY payload or attachment row that did not open with the adapter message key; it never reaches a socket. */
  recordAdapterMessageRejected(kind: RealtimeAdapterMessageRejection) {
    this.adapterMessageRejections.set(kind, (this.adapterMessageRejections.get(kind) ?? 0) + 1);
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_realtime_adapter_message_rejections_total',
        labels: { source: kind },
      }),
    );
  }

  recordPublishFailure(dispatcher: RealtimeDispatcherName = 'chat') {
    this.publishFailures += 1;
    this.dispatcherMetrics[dispatcher].lastFailureAt = new Date().toISOString();
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_realtime_publish_failures_total',
        labels: { dispatcher },
      }),
    );
  }

  recordDispatcherSkipped(input: {
    dispatcher: RealtimeDispatcherName;
    skippedReason: RealtimeDispatcherSkippedReason;
    now: Date;
  }) {
    const metrics = this.dispatcherMetrics[input.dispatcher];
    metrics.totalSkippedPublisherUnbound += input.skippedReason === 'PUBLISHER_UNBOUND' ? 1 : 0;
    metrics.lastClaimedCount = 0;
    metrics.lastPublishedCount = 0;
    metrics.lastFailedCount = 0;
    metrics.lastSkippedReason = input.skippedReason;
    metrics.lastRunAt = input.now.toISOString();
    metrics.oldestClaimedOutboxLagSeconds = 0;
    recordDomainMetricSafely(this.domainMetrics, (domainMetrics) => {
      domainMetrics.incrementCounter({
        name: 'api_realtime_dispatch_batches_total',
        labels: {
          dispatcher: input.dispatcher,
          outcome: input.skippedReason,
        },
      });
      domainMetrics.setGauge({
        name: 'api_realtime_dispatch_oldest_claimed_outbox_lag_seconds',
        labels: { dispatcher: input.dispatcher },
        value: 0,
      });
    });
  }

  recordDispatcherBatch(input: {
    dispatcher: RealtimeDispatcherName;
    claimedCount: number;
    publishedCount: number;
    failedCount: number;
    oldestOccurredAt: Date | null;
    now: Date;
  }) {
    const metrics = this.dispatcherMetrics[input.dispatcher];
    metrics.totalClaimed += input.claimedCount;
    metrics.totalPublished += input.publishedCount;
    metrics.totalFailed += input.failedCount;
    metrics.lastClaimedCount = input.claimedCount;
    metrics.lastPublishedCount = input.publishedCount;
    metrics.lastFailedCount = input.failedCount;
    metrics.lastSkippedReason = null;
    metrics.lastRunAt = input.now.toISOString();
    metrics.oldestClaimedOutboxLagSeconds = input.oldestOccurredAt
      ? Math.max(0, Math.floor((input.now.getTime() - input.oldestOccurredAt.getTime()) / 1000))
      : 0;
    if (input.failedCount > 0) {
      metrics.lastFailureAt = input.now.toISOString();
    }

    if (input.dispatcher === 'chat') {
      this.oldestClaimedOutboxLagSeconds = metrics.oldestClaimedOutboxLagSeconds;
    }
    recordDomainMetricSafely(this.domainMetrics, (domainMetrics) => {
      domainMetrics.incrementCounter({
        name: 'api_realtime_dispatch_batches_total',
        labels: {
          dispatcher: input.dispatcher,
          outcome: input.failedCount > 0 ? 'failure' : 'success',
        },
      });
      domainMetrics.setGauge({
        name: 'api_realtime_dispatch_oldest_claimed_outbox_lag_seconds',
        labels: { dispatcher: input.dispatcher },
        value: metrics.oldestClaimedOutboxLagSeconds,
      });
    });
  }

  snapshot() {
    return {
      connectedSockets: this.connectedSockets,
      totalConnections: this.totalConnections,
      publishFailures: this.publishFailures,
      oldestClaimedOutboxLagSeconds: this.oldestClaimedOutboxLagSeconds,
      dispatchers: {
        chat: { ...this.dispatcherMetrics.chat },
        notification: { ...this.dispatcherMetrics.notification },
      },
      originRejections: this.originRejections,
      rateLimitRejections: Object.fromEntries(this.rateLimitRejections),
      authFailures: Object.fromEntries(this.authFailures),
      listenConnected: this.listenConnected,
      listenConnectionLosses: this.listenConnectionLosses,
      adapterMessageRejections: Object.fromEntries(this.adapterMessageRejections),
    };
  }

  private countClientConnectionFailure(reason: RealtimeConnectionFailureReason, value?: number) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_realtime_client_connection_failures_total',
        labels: { reason },
        ...(value === undefined ? {} : { value }),
      }),
    );
  }

  private countRateLimit(scope: string) {
    this.rateLimitRejections.set(scope, (this.rateLimitRejections.get(scope) ?? 0) + 1);
  }

  private recordRejection(labels: { namespace: string; reason: string; scope: string }) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({ name: 'api_realtime_rejections_total', labels }),
    );
  }
}
