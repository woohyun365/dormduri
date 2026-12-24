import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { DomainMetricsPort } from '../../platform/observability/metrics/domain-metrics.port.js';
import { buildRetentionOperationalAlerts } from './retention-alerts.js';
import { buildRetentionSweepEmission } from './retention-metrics.js';
import {
  RetentionObservabilityService,
  retentionOverdueSeconds,
} from './retention-observability.service.js';
import type { RetentionBacklogSnapshot } from './retention-observability.types.js';

const sensitiveRetentionLogKeys = [
  'encryptedIdentifierPayload',
  'encryptedPayload',
  'decryptedPayload',
  'identifier',
  'identifierValue',
  'approvalReference',
  'purpose',
  'rawPayload',
  'body',
  'conversationBody',
] as const;

describe('retention-observability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('manual review/retry exhaustion/key unavailable를 운영 alert로 분리한다', () => {
    const snapshot: RetentionBacklogSnapshot = {
      archiveDueCount: 0,
      archiveManualReviewCount: 2,
      archiveRetryExhaustedCount: 1,
      keyUnavailableCount: 1,
    };

    const alerts = buildRetentionOperationalAlerts(snapshot, '2026-05-26T00:00:00.000Z');

    expect(alerts.map((alert) => alert.type)).toEqual([
      'RETENTION_ARCHIVE_MANUAL_REVIEW',
      'RETENTION_RETRY_EXHAUSTED',
      'RETENTION_KEY_UNAVAILABLE',
    ]);
    expect(alerts.filter((alert) => alert.severity === 'critical')).toHaveLength(2);
  });

  it('archive job backlog를 metric signal로 변환한다', async () => {
    const prisma = makeBacklogPrisma({ archiveDueCount: 7, keyUnavailableCount: 1 });

    const emission = await buildRetentionSweepEmission({
      prisma: prisma as never,
      now: new Date('2026-05-26T00:00:00.000Z'),
      durationMs: 456,
    });

    expect(metricValue(emission.metrics, 'retention.archive.jobs.due')).toBe(7);
    expect(metricValue(emission.metrics, 'retention.archive.jobs.manual_review')).toBe(1);
    expect(metricValue(emission.metrics, 'retention.archive.jobs.retry_exhausted')).toBe(1);
    expect(metricValue(emission.metrics, 'retention.key.unavailable')).toBe(1);
    expect(emission.alerts.map((alert) => alert.type)).toEqual(
      expect.arrayContaining(['RETENTION_ARCHIVE_MANUAL_REVIEW', 'RETENTION_KEY_UNAVAILABLE']),
    );
    expect(prisma.archiveJob.count).toHaveBeenCalledWith({
      where: {
        status: { in: ['PENDING', 'RETRY_SCHEDULED'] },
        nextRunAt: { lte: new Date('2026-05-26T00:00:00.000Z') },
      },
    });
  });

  it('metric/alert logger payload를 allowlist shape와 민감값 없는 metadata로 제한한다', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);
    const prisma = makeBacklogPrisma({ archiveDueCount: 101, keyUnavailableCount: 1 });

    await service.emitSweep({
      prisma: prisma as never,
      now: new Date('2026-05-26T00:00:00.000Z'),
      durationMs: 123,
    });

    const loggerCalls: unknown[][] = [
      ...(logSpy.mock.calls as unknown[][]),
      ...(warnSpy.mock.calls as unknown[][]),
      ...(errorSpy.mock.calls as unknown[][]),
    ];
    const logPayloads = loggerCalls.flatMap((call): RetentionLogPayload[] => {
      const payload = call[0];
      return isRetentionLogPayload(payload) ? [payload] : [];
    });

    expect(logPayloads.length).toBeGreaterThan(0);
    for (const payload of logPayloads) {
      if ('name' in payload) {
        expect(Object.keys(payload)).toEqual(
          expect.arrayContaining(['event', 'name', 'observedAt', 'value']),
        );
        expect(Object.keys(payload).every((key) => metricLogKeys.has(key))).toBe(true);
      }
      if ('type' in payload) {
        expect(Object.keys(payload).every((key) => alertLogKeys.has(key))).toBe(true);
      }
      const serialized = JSON.stringify(payload);
      for (const sensitiveKey of sensitiveRetentionLogKeys) {
        expect(serialized).not.toContain(sensitiveKey);
      }
    }

    expect(domainMetrics.setGauge).toHaveBeenCalledWith({
      name: 'api_retention_backlog_total',
      labels: { target: 'archive_jobs', state: 'due' },
      value: 101,
    });
    expect(domainMetrics.observeHistogram).toHaveBeenCalledExactlyOnceWith({
      name: 'api_retention_sweep_duration_seconds',
      labels: { target: 'all', outcome: 'success' },
      value: 0.123,
    });
  });

  it('key unavailable·retry 소진·manual review를 서로 다른 gauge label로 낸다', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);
    const prisma = makeBacklogPrisma({ archiveDueCount: 0, keyUnavailableCount: 1 });
    prisma.archiveJob.findMany.mockResolvedValue([
      { attemptCount: 5, maxAttempts: 5, lastErrorCode: 'CHAT_BODY_KEY_UNAVAILABLE' },
      { attemptCount: 1, maxAttempts: 5, lastErrorCode: 'ARCHIVE_FAILED' },
    ]);

    await service.emitSweep({
      prisma: prisma as never,
      now: new Date('2026-05-26T00:00:00.000Z'),
      durationMs: 1,
    });

    for (const [target, state, value] of [
      ['key', 'unavailable', 1],
      ['archive_jobs', 'retry_exhausted', 1],
      ['archive_jobs', 'manual_review', 2],
      ['archive_jobs', 'due', 0],
    ] as const) {
      expect(domainMetrics.setGauge).toHaveBeenCalledWith({
        name: 'api_retention_backlog_total',
        labels: { target, state },
        value,
      });
    }
  });

  it('1년 검토 기한이 지난 보존 건수를 대상 id 없이 gauge로 낸다', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);
    const prisma = makeBacklogPrisma({ archiveDueCount: 0, keyUnavailableCount: 0 });
    prisma.retentionCase.count.mockResolvedValue(3);
    const now = new Date('2026-05-26T00:00:00.000Z');

    await service.emitSweep({ prisma: prisma as never, now, durationMs: 1 });

    expect(prisma.retentionCase.count).toHaveBeenCalledExactlyOnceWith({
      where: { reviewDueAt: { lte: now } },
    });
    expect(domainMetrics.setGauge).toHaveBeenCalledWith({
      name: 'api_retention_backlog_total',
      labels: { target: 'hold_review', state: 'overdue' },
      value: 3,
    });
    expect(logSpy).toHaveBeenCalledWith({
      event: 'retention.metric',
      name: 'retention.hold.review.overdue',
      value: 3,
      observedAt: now.toISOString(),
    });
  });

  it('식별·보관 key version마다 남은 행 수를 target별 gauge로 내고 앞 sweep에 있다가 사라진 version은 0으로 쓴다', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);
    const prisma = makeBacklogPrisma({ archiveDueCount: 0, keyUnavailableCount: 0 });
    prisma.retainedIdentity.groupBy.mockResolvedValue([
      { identifierKeyVersion: 'local-v1', _count: { _all: 3 } },
      { identifierKeyVersion: 'x25519-20261220', _count: { _all: 2 } },
    ]);
    prisma.retainedVaultObject.groupBy.mockResolvedValue([
      { keyVersion: 'local-v1', _count: { _all: 5 } },
    ]);
    const sweep = () =>
      service.emitSweep({
        prisma: prisma as never,
        now: new Date('2026-05-26T00:00:00.000Z'),
        durationMs: 1,
      });

    await sweep();

    for (const [target, state, value] of [
      ['identity_key_version', 'local-v1', 3],
      ['identity_key_version', 'x25519-20261220', 2],
      ['vault_key_version', 'local-v1', 5],
    ] as const) {
      expect(domainMetrics.setGauge).toHaveBeenCalledWith({
        name: 'api_retention_backlog_total',
        labels: { target, state },
        value,
      });
    }

    prisma.retainedIdentity.groupBy.mockResolvedValue([
      { identifierKeyVersion: 'x25519-20261220', _count: { _all: 4 } },
    ]);
    prisma.retainedVaultObject.groupBy.mockResolvedValue([]);
    domainMetrics.setGauge.mockClear();

    await sweep();

    for (const [target, state, value] of [
      ['identity_key_version', 'local-v1', 0],
      ['identity_key_version', 'x25519-20261220', 4],
      ['vault_key_version', 'local-v1', 0],
    ] as const) {
      expect(domainMetrics.setGauge).toHaveBeenCalledWith({
        name: 'api_retention_backlog_total',
        labels: { target, state },
        value,
      });
    }
  });

  it('Prometheus bridge 기록 실패는 retention metric/alert logging을 깨지 않는다', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const domainMetrics = makeDomainMetrics();
    domainMetrics.setGauge.mockImplementation(() => {
      throw new Error('metric rejected');
    });
    const service = new RetentionObservabilityService(domainMetrics);

    await expect(
      service.emitSweep({
        prisma: makeBacklogPrisma({ archiveDueCount: 1, keyUnavailableCount: 0 }) as never,
        now: new Date('2026-05-26T00:00:00.000Z'),
        durationMs: 1,
      }),
    ).resolves.toMatchObject({
      snapshot: { archiveDueCount: 1 },
    });
  });

  it('파기 작업 한 번의 삭제 행 수를 더하고 가장 오래 밀린 행의 초를 gauge로 낸다', () => {
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);

    service.recordDisposalTaskRun('auth-security-event', { disposedCount: 3, overdueSeconds: 90 });

    expect(domainMetrics.incrementCounter).toHaveBeenCalledExactlyOnceWith({
      name: 'api_retention_task_disposed_total',
      labels: { task: 'auth-security-event' },
      value: 3,
    });
    expect(domainMetrics.setGauge).toHaveBeenCalledExactlyOnceWith({
      name: 'api_retention_task_overdue_seconds',
      labels: { task: 'auth-security-event' },
      value: 90,
    });
  });

  it('지운 행이 없으면 counter는 그대로 두고 밀린 초 gauge만 다시 낸다', () => {
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);

    service.recordDisposalTaskRun('auth-login-attempt', { disposedCount: 0, overdueSeconds: 0 });

    expect(domainMetrics.incrementCounter).not.toHaveBeenCalled();
    expect(domainMetrics.setGauge).toHaveBeenCalledExactlyOnceWith({
      name: 'api_retention_task_overdue_seconds',
      labels: { task: 'auth-login-attempt' },
      value: 0,
    });
  });

  it('기준 시각이 없는 오래된 행 수를 작업 이름의 backlog gauge로 낸다', () => {
    const domainMetrics = makeDomainMetrics();
    const service = new RetentionObservabilityService(domainMetrics);

    service.recordClockNotStarted('support-ticket', 4);

    expect(domainMetrics.setGauge).toHaveBeenCalledExactlyOnceWith({
      name: 'api_retention_backlog_total',
      labels: { target: 'support-ticket', state: 'clock_not_started' },
      value: 4,
    });
  });

  it('밀린 초는 기한이 없거나 아직 오지 않았으면 0, 지났으면 내림한 초다', () => {
    const now = new Date('2026-05-26T00:00:10.900Z');

    expect(retentionOverdueSeconds(null, now)).toBe(0);
    expect(retentionOverdueSeconds(new Date('2026-05-26T00:01:00.000Z'), now)).toBe(0);
    expect(retentionOverdueSeconds(new Date('2026-05-26T00:00:00.000Z'), now)).toBe(10);
  });
});

type RetentionLogPayload = Record<string, unknown>;

const metricLogKeys = new Set(['event', 'name', 'value', 'observedAt', 'tags']);
const alertLogKeys = new Set([
  'event',
  'type',
  'severity',
  'message',
  'observedAt',
  'count',
  'metadata',
]);

function metricValue(
  metrics: Array<{ name: string; value: number }>,
  name: string,
): number | undefined {
  return metrics.find((metric) => metric.name === name)?.value;
}

function makeBacklogPrisma(input: { archiveDueCount: number; keyUnavailableCount: number }) {
  return {
    archiveJob: {
      count: vi.fn().mockResolvedValue(input.archiveDueCount),
      findMany: vi.fn().mockResolvedValue(
        Array.from({ length: input.keyUnavailableCount }, () => ({
          attemptCount: 5,
          maxAttempts: 5,
          lastErrorCode: 'CHAT_BODY_KEY_UNAVAILABLE',
        })),
      ),
    },
    retainedIdentity: { groupBy: vi.fn().mockResolvedValue([]) },
    retainedVaultObject: { groupBy: vi.fn().mockResolvedValue([]) },
    retentionCase: { count: vi.fn().mockResolvedValue(0) },
  };
}

function isRetentionLogPayload(value: unknown): value is RetentionLogPayload {
  return value !== null && typeof value === 'object';
}

function makeDomainMetrics() {
  return {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
}
