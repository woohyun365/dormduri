import { Inject, Injectable, Optional } from '@nestjs/common';
import type { ChatRealtimeReplayFailureReason } from '@repo/shared/chat';
import {
  DOMAIN_METRICS_PORT,
  recordDomainMetricSafely,
  type DomainMetricsPort,
} from '../../platform/observability/metrics/domain-metrics.port.js';
import type { ChatRealtimeRateLimitScope } from './chat-realtime-rate-limiter.service.js';

export type ChatRealtimeSubscribeRejectionReason = 'INVALID_REQUEST' | 'UNAUTHORIZED_THREAD';

type OutboxPruneMetrics = {
  totalDeleted: number;
  totalFailures: number;
  lastDeletedCount: number;
  lastPrunedAt: string | null;
  lastFailureAt: string | null;
};

/** Chat-only realtime metrics: message/ticket/subscribe rejections, replay and outbox prune. */
@Injectable()
export class ChatRealtimeMetricsService {
  constructor(
    @Optional()
    @Inject(DOMAIN_METRICS_PORT)
    private readonly domainMetrics?: DomainMetricsPort,
  ) {}

  private readonly replayResyncRequired = new Map<ChatRealtimeReplayFailureReason, number>();
  private readonly rateLimitRejections = new Map<ChatRealtimeRateLimitScope, number>();
  private readonly subscribeRejections = new Map<ChatRealtimeSubscribeRejectionReason, number>();
  private readonly outboxPrune: OutboxPruneMetrics = {
    totalDeleted: 0,
    totalFailures: 0,
    lastDeletedCount: 0,
    lastPrunedAt: null,
    lastFailureAt: null,
  };

  recordRateLimitRejection(scope: ChatRealtimeRateLimitScope) {
    this.rateLimitRejections.set(scope, (this.rateLimitRejections.get(scope) ?? 0) + 1);
    this.recordRejectionMetric({ reason: 'rate_limit', scope });
  }

  recordSubscribeRejection(reason: ChatRealtimeSubscribeRejectionReason) {
    this.subscribeRejections.set(reason, (this.subscribeRejections.get(reason) ?? 0) + 1);
    this.recordRejectionMetric({ reason, scope: 'subscribe' });
  }

  recordReplayResyncRequired(reason: ChatRealtimeReplayFailureReason) {
    this.replayResyncRequired.set(reason, (this.replayResyncRequired.get(reason) ?? 0) + 1);
    this.recordRejectionMetric({ reason, scope: 'replay' });
  }

  recordOutboxPrune(input: { deletedCount: number; now: Date }) {
    this.outboxPrune.totalDeleted += input.deletedCount;
    this.outboxPrune.lastDeletedCount = input.deletedCount;
    this.outboxPrune.lastPrunedAt = input.now.toISOString();
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_chat_realtime_outbox_prune_total',
        labels: { outcome: 'success' },
        value: input.deletedCount,
      }),
    );
  }

  recordOutboxPruneFailure(input: { now: Date }) {
    this.outboxPrune.totalFailures += 1;
    this.outboxPrune.lastFailureAt = input.now.toISOString();
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_chat_realtime_outbox_prune_total',
        labels: { outcome: 'failure' },
      }),
    );
  }

  snapshot() {
    return {
      replayResyncRequired: Object.fromEntries(this.replayResyncRequired),
      outboxPrune: { ...this.outboxPrune },
      rateLimitRejections: Object.fromEntries(this.rateLimitRejections),
      subscribeRejections: Object.fromEntries(this.subscribeRejections),
    };
  }

  private recordRejectionMetric(input: { reason: string; scope: string }) {
    recordDomainMetricSafely(this.domainMetrics, (metrics) =>
      metrics.incrementCounter({
        name: 'api_chat_realtime_rejections_total',
        labels: input,
      }),
    );
  }
}
