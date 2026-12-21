import { describe, expect, it, vi } from 'vitest';
import type { DomainMetricsPort } from '../../platform/observability/metrics/domain-metrics.port.js';
import { RealtimeMetricsService } from './realtime.metrics.js';

describe('RealtimeMetricsService', () => {
  it('socket gauge/counter 이름과 instance-local accounting을 유지한다', () => {
    const bridge = makeDomainMetrics();
    const a = new RealtimeMetricsService(bridge);
    const b = new RealtimeMetricsService();
    a.recordSocketConnected();
    a.recordSocketConnected();
    b.recordSocketConnected();
    a.recordSocketDisconnected();
    a.recordSocketDisconnected();
    a.recordSocketDisconnected();
    expect(a.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 2 });
    expect(b.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
    expect(bridge.setGauge.mock.calls).toEqual(
      [1, 2, 1, 0, 0].map((value) => [{ name: 'api_realtime_connected_sockets', value }]),
    );
    expect(bridge.incrementCounter.mock.calls).toEqual([
      [{ name: 'api_realtime_connections_total' }],
      [{ name: 'api_realtime_connections_total' }],
    ]);
  });

  it.each(['setGauge', 'incrementCounter'] as const)(
    '%s bridge 실패는 socket의 local gauge/counter를 깨지 않는다',
    (method) => {
      const bridge = makeDomainMetrics();
      bridge[method].mockImplementation(() => {
        throw new Error('metric rejected');
      });
      const metrics = new RealtimeMetricsService(bridge);
      expect(() => metrics.recordSocketConnected()).not.toThrow();
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 1, totalConnections: 1 });
      expect(() => metrics.recordSocketDisconnected()).not.toThrow();
      expect(metrics.snapshot()).toMatchObject({ connectedSockets: 0, totalConnections: 1 });
    },
  );

  it('dispatcher batch·skip·publish failure를 dispatcher별 snapshot으로 구분한다', () => {
    const domainMetrics = makeDomainMetrics();
    const metrics = new RealtimeMetricsService(domainMetrics);
    const now = new Date('2026-06-02T03:00:00.000Z');

    metrics.recordDispatcherBatch({
      dispatcher: 'chat',
      claimedCount: 3,
      publishedCount: 2,
      failedCount: 1,
      oldestOccurredAt: new Date('2026-06-02T02:59:10.000Z'),
      now,
    });
    metrics.recordDispatcherSkipped({
      dispatcher: 'notification',
      skippedReason: 'PUBLISHER_UNBOUND',
      now,
    });
    metrics.recordPublishFailure('chat');

    expect(metrics.snapshot()).toMatchObject({
      oldestClaimedOutboxLagSeconds: 50,
      dispatchers: {
        chat: {
          totalClaimed: 3,
          totalPublished: 2,
          totalFailed: 1,
          lastClaimedCount: 3,
          lastPublishedCount: 2,
          lastFailedCount: 1,
          lastRunAt: now.toISOString(),
          oldestClaimedOutboxLagSeconds: 50,
        },
        notification: {
          totalSkippedPublisherUnbound: 1,
          lastSkippedReason: 'PUBLISHER_UNBOUND',
          lastRunAt: now.toISOString(),
        },
      },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_realtime_dispatch_batches_total',
      labels: { dispatcher: 'chat', outcome: 'failure' },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_realtime_dispatch_batches_total',
      labels: { dispatcher: 'notification', outcome: 'PUBLISHER_UNBOUND' },
    });
    expect(domainMetrics.incrementCounter).toHaveBeenCalledWith({
      name: 'api_realtime_publish_failures_total',
      labels: { dispatcher: 'chat' },
    });
    expect(domainMetrics.setGauge).toHaveBeenCalledWith({
      name: 'api_realtime_dispatch_oldest_claimed_outbox_lag_seconds',
      labels: { dispatcher: 'chat' },
      value: 50,
    });
  });

  it('handshake·연결 거부를 namespace·reason·scope label 하나의 family로 센다', () => {
    const domainMetrics = makeDomainMetrics();
    const metrics = new RealtimeMetricsService(domainMetrics);

    metrics.recordHandshakeRejection('origin');
    metrics.recordHandshakeRejection('rate_limit');
    metrics.recordConnectionAuthFailure('/chat', 'ticket_invalid');
    metrics.recordConnectionRateLimitRejection('/chat', 'realtime:connect:user');

    expect(metrics.snapshot()).toMatchObject({
      originRejections: 1,
      authFailures: { ticket_invalid: 1 },
      rateLimitRejections: { 'realtime:handshake:ip': 1, 'realtime:connect:user': 1 },
    });
    expect(domainMetrics.incrementCounter.mock.calls).toEqual([
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: 'none', reason: 'origin', scope: 'handshake' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: 'none', reason: 'rate_limit', scope: 'realtime:handshake:ip' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/chat', reason: 'ticket_invalid', scope: 'auth' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/chat', reason: 'rate_limit', scope: 'realtime:connect:user' },
        },
      ],
    ]);
  });

  it('ticket 빈도 거부는 namespace 없는 rate_limit, 합성 계정 거부는 그 namespace의 auth 거부로 센다', () => {
    const domainMetrics = makeDomainMetrics();
    const metrics = new RealtimeMetricsService(domainMetrics);

    metrics.recordTicketRateLimitRejection('realtime:ticket:user');
    metrics.recordTicketRateLimitRejection('realtime:ticket:ip');
    metrics.recordConnectionAuthFailure('/chat', 'synthetic_account');

    expect(metrics.snapshot()).toMatchObject({
      authFailures: { synthetic_account: 1 },
      rateLimitRejections: { 'realtime:ticket:user': 1, 'realtime:ticket:ip': 1 },
    });
    expect(domainMetrics.incrementCounter.mock.calls).toEqual([
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: 'none', reason: 'rate_limit', scope: 'realtime:ticket:user' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: 'none', reason: 'rate_limit', scope: 'realtime:ticket:ip' },
        },
      ],
      [
        {
          name: 'api_realtime_rejections_total',
          labels: { namespace: '/chat', reason: 'synthetic_account', scope: 'auth' },
        },
      ],
    ]);
  });
});

function makeDomainMetrics() {
  return {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
}
