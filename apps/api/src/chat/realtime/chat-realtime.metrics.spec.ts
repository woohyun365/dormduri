import { describe, expect, it, vi } from 'vitest';
import type { DomainMetricsPort } from '../../platform/observability/metrics/domain-metrics.port.js';
import { ChatRealtimeMetricsService } from './chat-realtime.metrics.js';

describe('ChatRealtimeMetricsService', () => {
  it('replay resync, prune, rate-limit failure를 이유별 snapshot으로 구분한다', () => {
    const domainMetrics = makeDomainMetrics();
    const metrics = new ChatRealtimeMetricsService(domainMetrics);
    const now = new Date('2026-06-02T03:00:00.000Z');

    metrics.recordReplayResyncRequired('CURSOR_EXPIRED');
    metrics.recordReplayResyncRequired('SCHEMA_UNSUPPORTED');
    metrics.recordOutboxPrune({ deletedCount: 7, now });
    metrics.recordRateLimitRejection('chat:message:pair');

    expect(metrics.snapshot()).toMatchObject({
      replayResyncRequired: {
        CURSOR_EXPIRED: 1,
        SCHEMA_UNSUPPORTED: 1,
      },
      outboxPrune: {
        totalDeleted: 7,
        lastDeletedCount: 7,
        lastPrunedAt: now.toISOString(),
      },
      rateLimitRejections: {
        'chat:message:pair': 1,
      },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_chat_realtime_outbox_prune_total',
      labels: { outcome: 'success' },
      value: 7,
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_chat_realtime_rejections_total',
      labels: { reason: 'rate_limit', scope: 'chat:message:pair' },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_chat_realtime_rejections_total',
      labels: { reason: 'CURSOR_EXPIRED', scope: 'replay' },
    });
  });

  it('Prometheus bridge 기록 실패는 realtime snapshot 기록을 깨지 않는다', () => {
    const domainMetrics = makeDomainMetrics();
    domainMetrics.incrementCounter.mockImplementation(() => {
      throw new Error('metric rejected');
    });
    const metrics = new ChatRealtimeMetricsService(domainMetrics);

    expect(() => metrics.recordRateLimitRejection('chat:message:user')).not.toThrow();
    expect(metrics.snapshot().rateLimitRejections).toEqual({ 'chat:message:user': 1 });
  });
});

function makeDomainMetrics() {
  return {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
}
