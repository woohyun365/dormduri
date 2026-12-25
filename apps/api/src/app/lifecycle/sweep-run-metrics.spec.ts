import { describe, expect, it, vi } from 'vitest';
import { BackgroundJobMetricsService } from '#platform/background-jobs/background-job-metrics.service.js';
import type { DomainMetricsPort } from '#platform/observability/metrics/domain-metrics.port.js';
import { recordSweepRunMetrics } from './sweep-run-metrics.js';

function createMetrics() {
  const port = {
    incrementCounter: vi.fn(),
    setGauge: vi.fn(),
    observeHistogram: vi.fn(),
  } satisfies DomainMetricsPort;
  return { port, service: new BackgroundJobMetricsService(port) };
}

type SweepResults = Record<string, object>;

const at = new Date('2026-06-01T00:00:05.900Z');
const atSeconds = Date.parse('2026-06-01T00:00:05.000Z') / 1_000;

describe('recordSweepRunMetrics', () => {
  it('끝난 작업마다 마지막 성공 시각을, 실패가 없으면 sweep 성공 시각을 기록한다', () => {
    const { port, service } = createMetrics();
    vi.useFakeTimers({ now: at });
    try {
      recordSweepRunMetrics<SweepResults>(service, 'retention_sweep', {
        ranAt: at.toISOString(),
        results: { 'archive-job-retry': {}, 'auth-security-event': {} },
        failedTasks: [],
        disabledTasks: ['auth-login-attempt'],
        deferredTasks: ['auth-verification-code'],
      });
    } finally {
      vi.useRealTimers();
    }

    expect(port.setGauge.mock.calls).toEqual([
      [
        {
          name: 'api_background_job_task_last_success_timestamp_seconds',
          labels: { job: 'retention_sweep', task: 'archive-job-retry' },
          value: atSeconds,
        },
      ],
      [
        {
          name: 'api_background_job_task_last_success_timestamp_seconds',
          labels: { job: 'retention_sweep', task: 'auth-security-event' },
          value: atSeconds,
        },
      ],
      [
        {
          name: 'api_background_job_last_success_timestamp_seconds',
          labels: { job: 'retention_sweep' },
          value: atSeconds,
        },
      ],
    ]);
    // A turned-off or deferred task records neither a success nor a failure.
    expect(port.incrementCounter).not.toHaveBeenCalled();
  });

  it('실패한 작업은 작업별 실패 수와 sweep 실패 수를 올리고 sweep 성공 시각은 그대로 둔다', () => {
    const { port, service } = createMetrics();

    recordSweepRunMetrics<SweepResults>(service, 'lifecycle_sweep', {
      ranAt: at.toISOString(),
      results: { matchTransitions: {} },
      failedTasks: ['threadTransitions'],
      disabledTasks: [],
      deferredTasks: [],
    });

    expect(port.incrementCounter.mock.calls).toEqual([
      [
        {
          name: 'api_background_job_task_failures_total',
          labels: { job: 'lifecycle_sweep', task: 'threadTransitions' },
        },
      ],
      [{ name: 'api_background_job_failures_total', labels: { job: 'lifecycle_sweep' } }],
    ]);
    expect(port.setGauge).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        name: 'api_background_job_task_last_success_timestamp_seconds',
        labels: { job: 'lifecycle_sweep', task: 'matchTransitions' },
      }),
    );
  });

  it('metrics service가 없으면 아무것도 하지 않는다', () => {
    expect(() =>
      recordSweepRunMetrics(undefined, 'lifecycle_sweep', {
        ranAt: at.toISOString(),
        results: {},
        failedTasks: ['matchTransitions'],
        disabledTasks: [],
        deferredTasks: [],
      }),
    ).not.toThrow();
  });
});
