import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useIntegrationTestSuite } from '../_support/integration-suite.js';
import { RELEASE_SMOKE_AUTH_METRICS } from './release-smoke-auth-metrics.js';

// Same match as the release smoke script: a HELP line or a sample line that starts with the metric name.
function scrapeHasMetric(scrape: string, metric: string): boolean {
  return scrape
    .split('\n')
    .some((line) => line.startsWith(`# HELP ${metric}`) || line.startsWith(metric));
}

describe('Fresh API process metrics', () => {
  const suite = useIntegrationTestSuite('fresh_process_metrics');

  // The release smoke and the restore drill scrape a new API process that has not served any auth
  // request yet.
  it('exposes every auth metric the release smoke requires before any auth request', async () => {
    const response = await request(suite.app.getHttpServer() as Parameters<typeof request>[0]).get(
      '/internal/metrics',
    );
    expect(response.status).toBe(200);

    const missing = RELEASE_SMOKE_AUTH_METRICS.filter(
      (metric) => !scrapeHasMetric(response.text, metric),
    );
    expect(missing).toEqual([]);
  });
});
